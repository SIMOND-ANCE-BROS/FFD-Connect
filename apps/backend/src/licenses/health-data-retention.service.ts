import { Injectable, Logger, OnModuleInit } from "@nestjs/common";
import { Cron, CronExpression } from "@nestjs/schedule";
import {
  LicenseRenewalDocumentType,
  LicenseRenewalStatus,
  Prisma,
} from "@prisma/client";
import * as Sentry from "@sentry/nestjs";
import { HEALTH_DATA_ACCESS_ROUTES } from "../health-data-access/dto/health-data-access-log.dto";
import { HealthDataAccessLogService } from "../health-data-access/health-data-access-log.service";
import { PrismaService } from "../prisma/prisma.service";
import { BlobStorageService } from "../storage/blob-storage.service";
import { RenewalDocumentFileCleaner } from "../storage/renewal-document-file-cleaner.service";
import { getErrorMessage } from "../utils/error.utils";
import { healthDataPurgeDueSelect } from "../utils/prisma-selects";
import {
  RENEWAL_REASON_HEALTH_DATA,
  RENEWAL_REASON_NEUTRAL,
} from "./dto/admin-license-renewal.dto";
import { medicalCertificatePurgeDueAt } from "./medical-certificate-retention.util";

/**
 * Documents purgés par passage.
 *
 * Délibérément petit : chaque document déclenche une suppression de blob, et
 * toutes partent EN PARALLÈLE derrière le disjoncteur `azure-blob`, qui est
 * PARTAGÉ avec le streaming des musiques. Deux cents appels d'un coup sur un
 * stockage qui throttle ouvriraient le disjoncteur et couperaient la lecture
 * musicale des utilisateurs — une panne infligée par un travail de fond.
 */
const PURGE_BATCH_SIZE = 25;

/** Lignes antérieures datées par passage (voir {@link dateLegacyDocuments}). */
const BACKFILL_BATCH_SIZE = 200;

export interface HealthDataPurgeReport {
  /** Lignes antérieures qui ont reçu leur échéance pendant ce passage. */
  readonly dated: number;
  /** Documents arrivés à échéance et traités. */
  readonly due: number;
  /** Documents dont les données extraites ont été effacées. */
  readonly stripped: number;
  /** Lignes supprimées (fichier parti ET ligne effacée). */
  readonly purged: number;
  /** Échéances dont le fichier a résisté : retentées au passage suivant. */
  readonly retryLater: number;
  /** Passage abandonné faute de stockage utilisable. */
  readonly skipped: boolean;
}

/**
 * Sentry Crons (#489). The free Developer plan includes ONE cron monitor
 * (decision of 2026-12-17): it watches this pass, the most critical of the
 * in-process `@Cron` jobs — a legal obligation on article 9 health data, and
 * nobody would notice if it stopped.
 *
 * Limit: boot passes check in too (they bypass the scheduler), so a broken
 * `@nestjs/schedule` goes unnoticed as long as the app restarts at least once
 * a week. What is caught: this purge no longer running, failing, or stuck for
 * more than 30 min. Checking in on `cron` passes only is not an option: a
 * replica awake for less than an hour often sees no hourly pass (false alert).
 *
 * The task sends its own check-ins (outbound only): no inbound probe, so
 * nothing wakes the scale-to-zero app. The pass runs at every boot and every
 * hour while awake, but the app may sleep for days without being broken:
 * expected every day, missed only after 6 more days (7 days without any
 * pass). Deploys and beta testers wake staging well within that.
 */
type MonitorConfig = NonNullable<Parameters<typeof Sentry.captureCheckIn>[1]>;

export const HEALTH_DATA_RETENTION_MONITOR_SLUG = "health-data-retention";
export const HEALTH_DATA_RETENTION_MONITOR_CONFIG = {
  schedule: { type: "interval", value: 1, unit: "day" },
  checkinMargin: 6 * 24 * 60,
  // A pass takes seconds (batches of 25): 30 min means it is stuck.
  maxRuntime: 30,
  failureIssueThreshold: 1,
  recoveryThreshold: 1,
} as const satisfies MonitorConfig;

const EMPTY_REPORT: HealthDataPurgeReport = {
  dated: 0,
  due: 0,
  stripped: 0,
  purged: 0,
  retryLater: 0,
  skipped: false,
};

/**
 * Applique la rétention annoncée sur les données de santé (issue #62).
 *
 * La politique de confidentialité publiée promet la suppression du certificat
 * médical « au plus tard 12 mois après la fin de validité ». Avant ce service,
 * **rien ne supprimait jamais** ni le fichier archivé ni les `ocrData` extraites
 * par OCR — qui contenaient `rawText`, 500 caractères bruts du certificat
 * (plus écrit ni renvoyé depuis #224).
 *
 * ## Pourquoi un `@Cron` in-process ET un passage au démarrage
 *
 * Le backend tourne à `minReplicas=0`. Un `@Cron` in-process ne déclenche
 * aucune requête HTTP, donc ne réveille aucun conteneur et ne coûte rien — mais
 * il ne s'exécute que si une réplique est déjà vivante. Une planification à
 * heure fixe pourrait donc ne JAMAIS tomber pendant une fenêtre d'éveil. D'où
 * les deux déclencheurs ; le démarrage à froid est le seul instant certain.
 *
 * ## L'effacement se fait en deux temps, et l'ordre est raisonné
 *
 * 1. `ocrData` est vidé pour TOUT document échu ; sur sa demande, le
 *    commentaire de modération est effacé et le motif MEDICAL_RESTRICTION
 *    ramené à OTHER (#266). Ce sont des écritures en base : elles
 *    n'échouent pas parce qu'un stockage externe va mal. Le texte de santé
 *    disparaît donc à l'heure dite, quoi qu'il arrive au fichier.
 * 2. Le fichier est supprimé, et la ligne seulement ensuite — elle est le seul
 *    pointeur vers le blob. L'effacer alors que le fichier a résisté
 *    abandonnerait un certificat que plus rien ne désigne.
 *
 * ## Périmètre
 *
 * Uniquement les `MEDICAL_CERTIFICATE`, seuls documents de santé au sens de
 * l'article 9. Le certificat de licence relève de la ligne « Compte & licence »
 * de la politique (3 ans), pas de celle-ci.
 */
@Injectable()
export class HealthDataRetentionService implements OnModuleInit {
  private readonly logger = new Logger(HealthDataRetentionService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly fileCleaner: RenewalDocumentFileCleaner,
    private readonly blobStorage: BlobStorageService,
    private readonly healthAccess: HealthDataAccessLogService,
  ) {}

  onModuleInit(): void {
    void this.runPass("boot");
  }

  @Cron(CronExpression.EVERY_HOUR)
  async handleCron(): Promise<void> {
    await this.runPass("cron");
  }

  /**
   * Enveloppe qui journalise le résultat ET l'échec.
   *
   * Sans elle, un rejet de `purgeExpiredHealthData` finissait dans le
   * `console.error` de la librairie cron : ni logger Nest, ni Sentry. Un
   * contrôle de conformité peut échouer toutes les heures — ça ne doit pas
   * passer inaperçu.
   */
  private async runPass(trigger: "boot" | "cron"): Promise<void> {
    const monitorSlug = HEALTH_DATA_RETENTION_MONITOR_SLUG;
    const checkInId = Sentry.captureCheckIn(
      { monitorSlug, status: "in_progress" },
      HEALTH_DATA_RETENTION_MONITOR_CONFIG,
    );
    const startedAt = Date.now();
    // Both run even if the first fails: they are independent.
    const certificatesOk = await this.purgeCertificates(trigger);
    const accessLogOk = await this.purgeAccessLog(trigger);
    Sentry.captureCheckIn({
      checkInId,
      monitorSlug,
      status: certificatesOk && accessLogOk ? "ok" : "error",
      duration: (Date.now() - startedAt) / 1000,
    });
  }

  /**
   * True when the retention was applied. A pass skipped for lack of storage
   * counts as a failure for the monitor: no certificate was purged.
   */
  private async purgeCertificates(trigger: "boot" | "cron"): Promise<boolean> {
    try {
      const report = await this.purgeExpiredHealthData();
      // Journalisé À CHAQUE PASSAGE, y compris quand il n'y a rien à faire :
      // « zéro suppression » et « la purge ne tourne plus » doivent être
      // distinguables depuis les journaux.
      this.logger.log(
        `Health data retention (${trigger}): ${report.purged} purged, ` +
          `${report.stripped} stripped, ${report.retryLater} kept for retry, ` +
          `${report.dated} dated${report.skipped ? " — SKIPPED" : ""}`,
      );
      if (report.retryLater > 0) {
        this.logger.warn(
          `Health data retention: ${report.retryLater} document(s) past due whose file could not be deleted`,
        );
      }
      return !report.skipped;
    } catch (error) {
      const message = getErrorMessage(error);
      this.logger.error(`Health data retention pass failed: ${message}`);
      Sentry.captureMessage("Health data retention pass failed", {
        level: "error",
        tags: { rgpd: "retention-purge-failed", trigger },
        extra: { error: message },
      });
      return false;
    }
  }

  /**
   * Rétention du journal des accès aux données de santé (#63) : 1 an. Une
   * suppression indexée sur `createdAt`, dans le même passage que la purge
   * des certificats — pas de nouvelle planification. Indépendante du stockage
   * blob, et son échec n'empêche pas la purge des certificats.
   */
  private async purgeAccessLog(trigger: "boot" | "cron"): Promise<boolean> {
    try {
      const removed = await this.healthAccess.purgeExpired();
      if (removed > 0) {
        this.logger.log(
          `Health data access log retention (${trigger}): ${removed} row(s) purged`,
        );
      }
      return true;
    } catch (error) {
      const message = getErrorMessage(error);
      this.logger.error(`Health data access log purge failed: ${message}`);
      Sentry.captureMessage("Health data access log purge failed", {
        level: "error",
        tags: { rgpd: "access-log-purge-failed", trigger },
        extra: { error: message },
      });
      return false;
    }
  }

  async purgeExpiredHealthData(): Promise<HealthDataPurgeReport> {
    // Sans stockage utilisable, la purge ne peut pas prouver qu'un fichier est
    // parti. Avancer quand même reviendrait à effacer les lignes et à laisser
    // les certificats dans le conteneur, sans plus aucun pointeur.
    if (!this.blobStorage.isEnabled()) {
      this.logger.warn(
        "Health data retention skipped: blob storage is not configured",
      );
      return { ...EMPTY_REPORT, skipped: true };
    }

    const dated = await this.dateLegacyDocuments();

    const due = await this.prisma.licenseRenewalDocument.findMany({
      where: {
        type: LicenseRenewalDocumentType.MEDICAL_CERTIFICATE,
        purgeDueAt: { lte: new Date() },
        // A request awaiting a decision keeps its certificate (#271): the
        // administrator must see it, and an approval requires it. The
        // published policy keeps health data "le temps nécessaire à la
        // vérification de l'aptitude"; once decided, the stored due date
        // applies again (already past: purged at the next pass). Drafts are
        // NOT exempt: an abandoned draft would otherwise keep it forever.
        request: { status: { not: LicenseRenewalStatus.PENDING } },
      },
      select: healthDataPurgeDueSelect,
      orderBy: { purgeDueAt: "asc" },
      take: PURGE_BATCH_SIZE,
    });
    if (due.length === 0) return { ...EMPTY_REPORT, dated };

    // 1. Les données extraites d'abord : écriture en base, elle aboutit même si
    //    le stockage se comporte mal. Le texte du certificat ne survit donc pas
    //    à son échéance, quel que soit le sort du fichier.
    const stripped = await this.prisma.licenseRenewalDocument.updateMany({
      where: { id: { in: due.map((document) => document.id) } },
      data: { ocrData: Prisma.DbNull },
    });
    // Modération (#266) : le commentaire de l'administrateur peut décrire le
    // certificat, et le motif MEDICAL_RESTRICTION est lui-même une donnée de
    // santé. Ils partent avec le certificat : le commentaire est effacé, le
    // motif ramené à OTHER. Seule la trace neutre de la décision (statut,
    // date) demeure.
    const requestIds = [...new Set(due.map((document) => document.requestId))];
    await this.prisma.licenseRenewalRequest.updateMany({
      where: { id: { in: requestIds }, reviewComment: { not: null } },
      data: { reviewComment: null },
    });
    await this.prisma.licenseRenewalRequest.updateMany({
      where: {
        id: { in: requestIds },
        rejectionReason: RENEWAL_REASON_HEALTH_DATA,
      },
      data: { rejectionReason: RENEWAL_REASON_NEUTRAL },
    });

    // 2. Le fichier, puis la ligne — et seulement pour les fichiers confirmés
    //    partis. Les autres restent échus et repassent à l'heure suivante.
    const removedFiles = await this.fileCleaner.deleteFiles(
      due.map((document) => document.filePath),
      "retention-purge",
    );
    const purgeable = due.filter((document) =>
      removedFiles.has(document.filePath),
    );
    if (purgeable.length > 0) {
      // The deletion and its trace (#63) commit together.
      await this.prisma.$transaction([
        this.prisma.licenseRenewalDocument.deleteMany({
          where: { id: { in: purgeable.map((document) => document.id) } },
        }),
        this.healthAccess.recordOp(
          purgeable.map((document) => ({
            subjectUserId: document.request.userId,
            actorUserId: null,
            actorRole: "SYSTEM",
            action: "DELETE",
            resourceType: "MEDICAL_CERTIFICATE",
            resourceId: document.id,
            route: HEALTH_DATA_ACCESS_ROUTES.retentionPurge,
          })),
        ),
      ]);
    }

    return {
      dated,
      due: due.length,
      stripped: stripped.count,
      purged: purgeable.length,
      retryLater: due.length - purgeable.length,
      skipped: false,
    };
  }

  /**
   * Renseigne `purgeDueAt` sur les lignes antérieures à son introduction.
   *
   * Le backfill vit ici, et pas dans la migration SQL : l'échéance se lit dans
   * `ocrData`, texte issu de l'OCR d'un document utilisateur. Une valeur de
   * forme plausible mais invalide ferait échouer un cast SQL, donc la migration,
   * donc le démarrage du conteneur. En TypeScript, elle retombe simplement sur
   * la règle de repli.
   *
   * Transitoire : une fois les lignes historiques datées, cette requête ne
   * ramène plus rien — les nouveaux documents reçoivent leur échéance à
   * l'écriture.
   */
  private async dateLegacyDocuments(): Promise<number> {
    const undated = await this.prisma.licenseRenewalDocument.findMany({
      where: {
        type: LicenseRenewalDocumentType.MEDICAL_CERTIFICATE,
        purgeDueAt: null,
      },
      select: { id: true, createdAt: true, ocrData: true },
      take: BACKFILL_BATCH_SIZE,
    });
    if (undated.length === 0) return 0;

    await this.prisma.$transaction(
      undated.map((document) =>
        this.prisma.licenseRenewalDocument.update({
          where: { id: document.id },
          data: { purgeDueAt: medicalCertificatePurgeDueAt(document) },
        }),
      ),
    );
    return undated.length;
  }
}
