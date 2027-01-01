import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import {
  LicenseRenewalDocumentType,
  Prisma,
  RegistrationStatus,
  UserRole,
} from "@prisma/client";
import { effectiveImpersonationEnd } from "../auth/impersonation-session";
import { hasRole, rolesOf, withActiveRole } from "../auth/roles";
import { wrongPasswordRefusal } from "../auth/wrong-password";
import { userRolesClubSelect } from "../utils/prisma-selects";
import { clubMembersScopeOf } from "../competitions/competition-organizer";
import { computeSoloAgeGroup, getReferenceYear } from "../common/age-group";
import { withDerivedCompetitionLevel } from "../common/competition-level";
import { PaginationParamsDto } from "../common/dto/pagination-params.dto";
import { createPaginatedResponse } from "../common/utils/pagination.util";
import { LicenseQrService } from "../licenses/qr/license-qr.service";
import { AppleWalletPassGenerator } from "../licenses/wallet/apple-wallet-pass.generator";
import { GoogleWalletPassService } from "../licenses/wallet/google-wallet-pass.service";
import { PrismaService } from "../prisma/prisma.service";
import { publicTrackName } from "../tracks/track-visibility.util";
import {
  bugReportExportSelect,
  competitionLevelsSelect,
  deviceTokenExportSelect,
  exportEventContextSelect,
  impersonationLogExportSelect,
  healthDataAccessLogExportSelect,
  parentalConsentExportSelect,
  licenseBaseSelect,
  clubMembershipExportSelect,
  licenseClaimExportSelect,
  partnerSearchBlockExportSelect,
  partnerSearchChoiceExportSelect,
  partnerSearchMessageExportSelect,
  partnerSearchProfileExportSelect,
  partnerSearchReportExportSelect,
  licenseRenewalRequestExportSelect,
  notificationPreferenceExportSelect,
  partnerRegistrationExportSelect,
  partnerRequestReceivedExportSelect,
  partnerRequestSentExportSelect,
  refreshTokenExportSelect,
  restoreKeyExportSelect,
  resultExportSelect,
  seatBookingExportSelect,
  soloTeamMembershipExportSelect,
  submittedTrackExportSelect,
  trackCorrectionExportSelect,
} from "../utils/prisma-selects";
import { pickRenewalOcrData } from "../licenses/renewal-ocr-data.util";
import { WdsfService } from "../wdsf/wdsf.service";
import { resolveWdsfFederation, wdsfNameMatches } from "../wdsf/wdsf.utils";
import { AccountDeletionService } from "./account-deletion.service";
import { HEALTH_DATA_ACCESS_ROUTES } from "../health-data-access/dto/health-data-access-log.dto";
import { HealthDataAccessLogService } from "../health-data-access/health-data-access-log.service";
import { verifyPassword } from "../utils/password-hash";

/** Champs de base récupérés pour tout utilisateur. */
const USER_BASE_SELECT = {
  id: true,
  email: true,
  firstName: true,
  lastName: true,
  role: true,
  category: true,
  ageGroup: true,
  // Per-discipline levels + deprecated single level (read fallback; served
  // derived from the per-discipline levels for older clients, #239).
  ...competitionLevelsSelect,
  clubName: true,
  createdAt: true,
  updatedAt: true,
  passportLevelLatin: true,
  passportLevelStandard: true,
  wdsfMin: true,
  wdsfNationality: true,
  wdsfLicenseType: true,
  wdsfAgeGroup: true,
  wdsfExpiresOn: true,
  wdsfFederation: true,
} satisfies Prisma.UserSelect;

/** Export RGPD : inscriptions avec le contexte compétition/épreuve. */
const EXPORT_REGISTRATION_SELECT = {
  id: true,
  status: true,
  partnerName: true,
  bibNumber: true,
  checkedIn: true,
  feePaid: true,
  coupleAgeGroup: true,
  createdAt: true,
  event: { select: exportEventContextSelect },
} satisfies Prisma.RegistrationSelect;

/** Export RGPD : partenariats (sans données du partenaire — RGPD tiers). */
const EXPORT_PARTNERSHIP_SELECT = {
  id: true,
  startDate: true,
  endDate: true,
  status: true,
  createdAt: true,
} satisfies Prisma.PartnershipSelect;

/** Construit l'objet wdsf pour l'API à partir des champs User. */
function buildWdsfFromUser(user: {
  wdsfMin: string | null;
  wdsfNationality: string | null;
  wdsfLicenseType: string | null;
  wdsfAgeGroup: string | null;
  wdsfExpiresOn: Date | null;
  wdsfFederation?: string | null;
}): {
  min: string;
  nationality?: string | null;
  licenseType?: string | null;
  ageGroup?: string | null;
  expiresOn?: string | null;
  federation: string | null;
} | null {
  if (!user.wdsfMin?.trim()) return null;
  return {
    min: user.wdsfMin.trim(),
    nationality: user.wdsfNationality ?? null,
    licenseType: user.wdsfLicenseType ?? null,
    ageGroup: user.wdsfAgeGroup ?? null,
    expiresOn: user.wdsfExpiresOn ? user.wdsfExpiresOn.toISOString() : null,
    // National federation read from WDSF when linked; licenses linked before
    // it was stored fall back on the nationality (France ⇒ FFD).
    federation:
      user.wdsfFederation?.trim() ||
      resolveWdsfFederation(null, user.wdsfNationality) ||
      null,
  };
}

/** Raw WDSF columns of USER_BASE_SELECT, as read from the database. */
type RawWdsfColumns = {
  wdsfMin: string | null;
  wdsfNationality: string | null;
  wdsfLicenseType: string | null;
  wdsfAgeGroup: string | null;
  wdsfExpiresOn: Date | null;
  wdsfFederation: string | null;
};

/**
 * Replaces the raw `wdsf*` columns by the built `wdsf` object (#972): the API
 * documents only the object, the columns would duplicate it outside the
 * contract. The RGPD export keeps them on purpose (raw stored data).
 */
function withWdsfObject<T extends RawWdsfColumns>(user: T) {
  const {
    wdsfMin: _min,
    wdsfNationality: _nationality,
    wdsfLicenseType: _licenseType,
    wdsfAgeGroup: _ageGroup,
    wdsfExpiresOn: _expiresOn,
    wdsfFederation: _federation,
    ...rest
  } = user;
  return { ...rest, wdsf: buildWdsfFromUser(user) };
}

/** Nombre de participants lu dans `Result.details` (JSON libre d'import). */
function totalParticipantsOf(details: Prisma.JsonValue): number | null {
  if (details && typeof details === "object" && !Array.isArray(details)) {
    const total = details.totalParticipants;
    return typeof total === "number" ? total : null;
  }
  return null;
}

/**
 * Cap of each list of the RGPD export (#1048). A list over its cap is cut to
 * its most recent rows and reported in `truncatedLists` with its real total,
 * never cut silently. Keys are the list names as they appear in `data`.
 */
const EXPORT_LIST_LIMITS = {
  registrations: 500,
  registrationsAsPartner: 500,
  partnershipsAsUser1: 100,
  partnershipsAsUser2: 100,
  partnerRequestsSent: 100,
  partnerRequestsReceived: 100,
  notifications: 500,
  deviceTokens: 50,
  notificationPrefs: 50,
  trackCorrectionsProposed: 500,
  licenseRenewalRequests: 100,
  soloTeamMemberships: 100,
  clubMemberships: 100,
  disciplines: 100,
  seatBookings: 500,
  submittedTracks: 500,
  // Worst case for ONE device: revoked refresh tokens are kept until they
  // expire (#885, 30 days) and the client rotates only when its 60 min access
  // token is refused, so at most 30 d x 24 h = 720 rows per device in
  // continuous use. The number of devices has no bound: beyond one device
  // used around the clock, the list is reported as truncated.
  refreshTokens: 720,
  restoreKeys: 100,
  parentalConsents: 100,
  partnerSearchMessagesSent: 1000,
  partnerSearchChoicesMade: 500,
  partnerSearchBlocksMade: 200,
  partnerSearchReportsMade: 100,
  results: 1000,
  bugReports: 200,
  impersonationsReceived: 200,
  healthDataAccesses: 500,
} as const;

type ExportList = keyof typeof EXPORT_LIST_LIMITS;

/** Lists whose total exceeds their cap, with the number exported and the total. */
function truncatedListsOf(
  totals: Record<ExportList, number>,
): Partial<Record<ExportList, { exported: number; total: number }>> {
  return Object.fromEntries(
    (Object.keys(EXPORT_LIST_LIMITS) as ExportList[])
      .filter((list) => totals[list] > EXPORT_LIST_LIMITS[list])
      .map((list) => [
        list,
        { exported: EXPORT_LIST_LIMITS[list], total: totals[list] },
      ]),
  );
}

@Injectable()
export class UsersService {
  constructor(
    private prisma: PrismaService,
    private accountDeletion: AccountDeletionService,
    private licenseQrService: LicenseQrService,
    private appleWalletPassGenerator: AppleWalletPassGenerator,
    private googleWalletPassService: GoogleWalletPassService,
    private wdsfService: WdsfService,
    private healthAccess: HealthDataAccessLogService,
  ) {}

  /**
   * Récupère tous les membres d'un club pour un organisateur
   *
   * Cette méthode récupère tous les utilisateurs (dancers) qui appartiennent
   * au même club que l'organisateur spécifié. Elle inclut les informations
   * de licence et les inscriptions de chaque membre, ainsi que le nom du
   * partenaire le plus fréquent pour les danses de couple.
   *
   * @param organizerId - ID de l'organisateur dont on veut récupérer les membres du club
   * @param pagination - Paramètres de pagination
   * @returns Liste paginée des membres du club avec leurs informations, licences et inscriptions
   * @throws NotFoundException si l'organisateur n'existe pas, n'a pas le rôle ORGANIZER, ou n'a pas de club assigné
   *
   * @example
   * ```typescript
   * const members = await usersService.findClubMembers('org-123', { skip: 0, take: 10 });
   * ```
   */
  async findClubMembers(
    organizerId: string,
    pagination: PaginationParamsDto = new PaginationParamsDto(),
  ) {
    const { skip, take } = pagination;

    // 1. Fetch Organizer to get their club
    const organizer = await this.prisma.user.findUnique({
      where: { id: organizerId },
      select: userRolesClubSelect,
    });

    if (!organizer || !hasRole(organizer, UserRole.CLUB)) {
      throw new NotFoundException("Organizer not found or invalid role");
    }

    const scope = clubMembersScopeOf(organizer);
    if (!scope) throw new NotFoundException("Organizer has no club assigned");

    // 2. Fetch the club's members (dancers only) with pagination
    const membersWhere: Prisma.UserWhereInput = {
      AND: [scope.members, withActiveRole(UserRole.LICENSEE)],
    };
    const [total, members] = await Promise.all([
      this.prisma.user.count({ where: membersWhere }),
      this.prisma.user.findMany({
        where: membersWhere,
        skip,
        take,
        select: {
          ...USER_BASE_SELECT,
          license: {
            select: {
              number: true,
              validUntil: true,
            },
          },
          registrations: {
            where: {
              status: {
                in: [RegistrationStatus.PENDING, RegistrationStatus.CONFIRMED],
              },
            },
            select: {
              id: true,
              partnerName: true,
            },
          },
        },
        orderBy: {
          lastName: "asc",
        },
      }),
    ]);

    const membersWithPartner = members.map((member) => {
      let partnerName = undefined;
      if (member.registrations.length > 0) {
        // Count occurances of partner names
        const counts: Record<string, number> = {};
        for (const Reg of member.registrations) {
          if (Reg.partnerName) {
            counts[Reg.partnerName] = (counts[Reg.partnerName] || 0) + 1;
          }
        }
        // Find max
        let max = 0;
        for (const [name, count] of Object.entries(counts)) {
          if (count > max) {
            max = count;
            partnerName = name;
          }
        }
      }
      const { registrations: _, ...rest } = member;
      return {
        // Deprecated single level derived for older app versions (#239).
        ...withDerivedCompetitionLevel(withWdsfObject(rest)),
        partnerName,
      };
    });

    return createPaginatedResponse(
      membersWithPartner,
      total,
      skip ?? 0,
      take ?? 10,
    );
  }

  /**
   * Récupère un utilisateur par son ID
   *
   * Cette méthode récupère les informations d'un utilisateur incluant sa licence.
   * Le mot de passe est automatiquement exclu du résultat pour des raisons de sécurité.
   *
   * @param id - ID de l'utilisateur à récupérer
   * @returns Informations de l'utilisateur (sans mot de passe) avec sa licence
   * @throws NotFoundException si l'utilisateur n'existe pas
   *
   * @example
   * ```typescript
   * const user = await usersService.findOne('user-123');
   * this.logger.log(`Utilisateur: ${user.firstName} ${user.lastName}`);
   * if (user.license) {
   *   this.logger.log(`Licence valide jusqu'au: ${user.license.validUntil}`);
   * }
   * ```
   */
  async findOne(id: string, { supportAccess = false } = {}) {
    // Utiliser select au lieu de include pour optimiser la requête
    const user = await this.prisma.user.findUnique({
      where: { id },
      select: {
        ...USER_BASE_SELECT,
        // Own data only: never in USER_BASE_SELECT, which also feeds the
        // club members list (data minimisation).
        extraRoles: true,
        birthDate: true,
        nationalRanking: true,
        // Store-review account: the app may tell the reviewer writes are simulated.
        isStoreReview: true,
        club: { select: { disabledAt: true } },
        license: { select: licenseBaseSelect },
        // Exclure le password explicitement
      },
    });

    if (!user) {
      throw new NotFoundException("User not found");
    }

    // The club status only feeds rolesOf; it must not leak into the payload.
    const { club, ...profile } = user;
    // Signed QR content of the license (#168) — null when signing is off,
    // and during a support access (#759): the static QR stays valid until the
    // licence expires, so it would let the intervening admin in instead of
    // the holder; same for the Wallet pass that carries it.
    const license = profile.license
      ? {
          ...profile.license,
          qrCode: supportAccess
            ? null
            : this.licenseQrService.buildQrCode(profile.license),
          // The app shows "Add to Apple Wallet" only when true (#162).
          appleWalletAvailable:
            !supportAccess && this.appleWalletPassGenerator.isAvailable(),
          // Same for "Add to Google Wallet", adults only (#165).
          googleWalletAvailable:
            !supportAccess &&
            this.googleWalletPassService.isAvailableFor(profile.birthDate),
        }
      : null;
    return {
      // Deprecated single level derived for older app versions (#239).
      ...withDerivedCompetitionLevel(withWdsfObject(profile)),
      license,
      roles: rolesOf({ ...profile, club }),
    };
  }

  /**
   * Met à jour la licence WDSF liée au compte de l'utilisateur (MIN + snapshot).
   * Appelé par le client après une vérification WDSF réussie (GET /wdsf/athlete/:min).
   */
  async updateWdsf(
    userId: string,
    data: {
      min: string;
      nationality?: string | null;
      licenseType?: string | null;
      ageGroup?: string | null;
      expiresOn?: string | null;
    } | null,
  ) {
    if (!data) {
      await this.prisma.user.update({
        where: { id: userId },
        data: {
          wdsfMin: null,
          wdsfNationality: null,
          wdsfLicenseType: null,
          wdsfAgeGroup: null,
          wdsfExpiresOn: null,
          wdsfFederation: null,
        },
      });
      return this.findOne(userId);
    }

    const expiresOnDate =
      typeof data.expiresOn === "string" && data.expiresOn.trim()
        ? new Date(data.expiresOn)
        : null;
    if (expiresOnDate && Number.isNaN(expiresOnDate.getTime())) {
      throw new Error("Invalid wdsf.expiresOn date");
    }

    const athlete = await this.assertWdsfNameMatchesAccount(
      userId,
      data.min.trim(),
    );

    await this.prisma.user.update({
      where: { id: userId },
      data: {
        wdsfMin: data.min.trim(),
        wdsfNationality: data.nationality?.trim() ?? null,
        wdsfLicenseType: data.licenseType?.trim() ?? null,
        wdsfAgeGroup: data.ageGroup?.trim() ?? null,
        wdsfExpiresOn: expiresOnDate,
        // Read server-side from WDSF, never trusted from the client payload.
        wdsfFederation: athlete.structure?.trim() || null,
      },
    });
    return this.findOne(userId);
  }

  /**
   * Refuse de lier un MIN WDSF dont le titulaire ne porte pas le nom du compte
   * (celui de la licence FFD). Le MIN est relu côté serveur auprès de la WDSF :
   * on ne fait jamais confiance au nom envoyé par le client.
   * Renvoie la fiche WDSF relue (fédération nationale comprise).
   */
  private async assertWdsfNameMatchesAccount(
    userId: string,
    min: string,
  ): Promise<{ structure?: string }> {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { firstName: true, lastName: true },
    });
    if (!user) {
      throw new NotFoundException("Utilisateur non trouvé");
    }
    const athlete = await this.wdsfService.getAthleteByMin(min);
    const wdsfName = `${athlete.firstName} ${athlete.lastName}`;
    if (!wdsfNameMatches(wdsfName, user.firstName, user.lastName)) {
      throw new BadRequestException({
        message:
          "Cette licence WDSF n'est pas à votre nom : le nom et le prénom doivent correspondre à ceux de votre licence FFD.",
        code: "WDSF_NAME_MISMATCH",
      });
    }
    return athlete;
  }

  /**
   * Met à jour la classe d'âge du licencié à partir de sa date de naissance
   * (règlement FFDanse Article 5 – Solo, année civile en cours).
   *
   * @param userId - ID de l'utilisateur
   * @param referenceYear - Année de référence (défaut: année en cours)
   * @returns La nouvelle classe d'âge ou null si pas de birthDate
   */
  async updateAgeGroupFromBirthDate(
    userId: string,
    referenceYear?: number,
  ): Promise<string | null> {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { birthDate: true },
    });
    if (!user?.birthDate) return null;
    const year = referenceYear ?? getReferenceYear(null);
    const ageGroup = computeSoloAgeGroup(user.birthDate, year);
    if (!ageGroup) return null;
    await this.prisma.user.update({
      where: { id: userId },
      data: { ageGroup },
    });
    return ageGroup;
  }

  /**
   * Export RGPD (portabilité des données, art. 20) : toutes les données
   * personnelles de l'utilisateur en un seul JSON. Jamais de secrets
   * (password, valeur des tokens) ni de données de tiers (partenaires),
   * hormis le numéro de licence que l'utilisateur a saisi dans ses demandes
   * de couple envoyées (#875).
   *
   * Les appareils enregistrés pour le push apparaissent en métadonnées
   * (plateforme, dates) : la donnée personnelle est déclarée, sans exposer la
   * valeur du token FCM qui permettrait de détourner la livraison.
   *
   * Les documents de renouvellement de licence n'exposent que la liste
   * blanche OCR (`pickRenewalOcrData`), jamais le texte brut ni le fichier.
   *
   * Arbitrages #251 (à revoir par le responsable de traitement) :
   * - sessions d'impersonation ciblant l'utilisateur : date, motif et RÔLE de
   *   l'auteur seulement, jamais son identité ni son IP (données d'un tiers),
   *   avec les écritures faites pendant chaque session (#761 : méthode,
   *   modèle de route, statut, date) ;
   * - sessions de connexion (refresh tokens) : métadonnées seulement (création,
   *   expiration, révocation), jamais le hash du token ;
   * - disciplines et niveaux (#1024) : les lignes `UserDiscipline` et les
   *   anciennes colonnes, telles que stockées ;
   * - journal d'audit admin (`AdminAuditLog`, actions effectuées PAR
   *   l'utilisateur en tant qu'admin) : EXCLU. C'est un journal de traçabilité
   *   de l'activité d'administration, dont les lignes (`before`/`after`)
   *   contiennent les données des comptes administrés, donc de tiers ; il reste
   *   communicable sur demande écrite (art. 15), après occultation des tiers ;
   * - journal des accès aux données de santé (#732) : lignes dont
   *   l'utilisateur est la personne concernée, avec la QUALITÉ de l'auteur
   *   (ADMIN, OWNER, IMPERSONATOR, SYSTEM), jamais son identité.
   */
  async exportMyData(userId: string) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: {
        ...USER_BASE_SELECT,
        extraRoles: true,
        birthDate: true,
        nationalRanking: true,
        lastLoginAt: true,
        // Date de désactivation du compte par un administrateur (#251).
        disabledAt: true,
        // Dernière version de la politique de confidentialité lue (#734).
        privacyPolicySeenVersion: true,
        // Preuve de l'acceptation des CGU par ce compte (#894).
        cguAcceptedVersion: true,
        cguAcceptedAt: true,
        license: {
          select: {
            number: true,
            category: true,
            clubName: true,
            validUntil: true,
            createdAt: true,
          },
        },
        registrations: {
          select: EXPORT_REGISTRATION_SELECT,
          orderBy: { createdAt: "desc" },
          take: EXPORT_LIST_LIMITS.registrations,
        },
        // Inscriptions où l'utilisateur est le partenaire (#251) : contexte
        // de l'épreuve, sans les données du licencié qui a inscrit le couple.
        registrationsAsPartner: {
          select: partnerRegistrationExportSelect,
          orderBy: { createdAt: "desc" },
          take: EXPORT_LIST_LIMITS.registrationsAsPartner,
        },
        partnershipsAsUser1: {
          select: EXPORT_PARTNERSHIP_SELECT,
          take: EXPORT_LIST_LIMITS.partnershipsAsUser1,
        },
        partnershipsAsUser2: {
          select: EXPORT_PARTNERSHIP_SELECT,
          take: EXPORT_LIST_LIMITS.partnershipsAsUser2,
        },
        // Adhésions au club, une par saison (#647).
        clubMemberships: {
          select: clubMembershipExportSelect,
          orderBy: { createdAt: "desc" },
          take: EXPORT_LIST_LIMITS.clubMemberships,
        },
        // Demandes de couple (#875) : envoyées avec le numéro saisi par
        // l'utilisateur, reçues sans les données du demandeur (tiers).
        partnerRequestsSent: {
          select: partnerRequestSentExportSelect,
          orderBy: { createdAt: "desc" },
          take: EXPORT_LIST_LIMITS.partnerRequestsSent,
        },
        partnerRequestsReceived: {
          select: partnerRequestReceivedExportSelect,
          orderBy: { createdAt: "desc" },
          take: EXPORT_LIST_LIMITS.partnerRequestsReceived,
        },
        notifications: {
          select: { title: true, body: true, isRead: true, createdAt: true },
          orderBy: { createdAt: "desc" },
          take: EXPORT_LIST_LIMITS.notifications,
        },
        // Appareils enregistrés pour les notifications push : un token FCM est
        // un identifiant d'appareil, donc une donnée personnelle au sens de
        // l'art. 15. On exporte les MÉTADONNÉES sans la valeur du token —
        // l'exporter en clair créerait un vecteur de fuite (quiconque connaît un
        // token peut le ré-attribuer à son compte via POST /device-token).
        deviceTokens: {
          select: deviceTokenExportSelect,
          orderBy: { lastSeenAt: "desc" },
          take: EXPORT_LIST_LIMITS.deviceTokens,
        },
        // Réglages de notification explicitement enregistrés. L'absence de
        // ligne n'est pas une donnée manquante : elle signifie « défaut du
        // catalogue » (cf. notification-catalog.ts), ce que l'export reflète
        // honnêtement en ne listant que les choix réellement exprimés.
        notificationPrefs: {
          select: notificationPreferenceExportSelect,
          orderBy: { updatedAt: "desc" },
          take: EXPORT_LIST_LIMITS.notificationPrefs,
        },
        // Propositions de correction de musiques : le contenu soumis (valeurs,
        // commentaire) et la décision, sans l'identité de l'administrateur.
        trackCorrectionsProposed: {
          select: trackCorrectionExportSelect,
          orderBy: { createdAt: "desc" },
          take: EXPORT_LIST_LIMITS.trackCorrectionsProposed,
        },
        // Demandes de renouvellement de licence (#241) : statut, dates et,
        // par document, type, date de dépôt et données lues — filtrées plus
        // bas par la liste blanche OCR (jamais le texte brut du certificat
        // médical). Le fichier et sa référence de stockage restent internes.
        licenseRenewalRequests: {
          select: licenseRenewalRequestExportSelect,
          orderBy: { createdAt: "desc" },
          take: EXPORT_LIST_LIMITS.licenseRenewalRequests,
        },
        // Preuve de licence (#987) : l'état de la demande, sans le fichier ni
        // l'administrateur.
        licenseClaim: { select: licenseClaimExportSelect },
        // Recherche de partenaire (#8) : son profil, ce qu'il a écrit et ses
        // choix. Jamais les messages, le nom ni le choix d'une autre personne.
        partnerSearchProfile: { select: partnerSearchProfileExportSelect },
        partnerSearchMessagesSent: {
          select: partnerSearchMessageExportSelect,
          orderBy: { createdAt: "desc" },
          take: EXPORT_LIST_LIMITS.partnerSearchMessagesSent,
        },
        partnerSearchChoicesMade: {
          select: partnerSearchChoiceExportSelect,
          orderBy: { createdAt: "desc" },
          take: EXPORT_LIST_LIMITS.partnerSearchChoicesMade,
        },
        partnerSearchBlocksMade: {
          select: partnerSearchBlockExportSelect,
          orderBy: { createdAt: "desc" },
          take: EXPORT_LIST_LIMITS.partnerSearchBlocksMade,
        },
        partnerSearchReportsMade: {
          select: partnerSearchReportExportSelect,
          orderBy: { createdAt: "desc" },
          take: EXPORT_LIST_LIMITS.partnerSearchReportsMade,
        },
        soloTeamMemberships: {
          select: soloTeamMembershipExportSelect,
          orderBy: { createdAt: "desc" },
          take: EXPORT_LIST_LIMITS.soloTeamMemberships,
        },
        seatBookings: {
          select: seatBookingExportSelect,
          orderBy: { createdAt: "desc" },
          take: EXPORT_LIST_LIMITS.seatBookings,
        },
        // Musiques proposées (#251) : nom filtré plus bas (publicTrackName).
        submittedTracks: {
          select: submittedTrackExportSelect,
          orderBy: { createdAt: "desc" },
          take: EXPORT_LIST_LIMITS.submittedTracks,
        },
        // Sessions de connexion (#251) : métadonnées seulement, jamais le
        // hash du token (secret d'authentification). Plafond calé sur le pire
        // cas d'un appareil : cf. EXPORT_LIST_LIMITS.
        refreshTokens: {
          select: refreshTokenExportSelect,
          orderBy: { createdAt: "desc" },
          take: EXPORT_LIST_LIMITS.refreshTokens,
        },
        // Android restore keys (#1557): dates only, one per open session.
        restoreKeys: {
          select: restoreKeyExportSelect,
          orderBy: { createdAt: "desc" },
          take: EXPORT_LIST_LIMITS.restoreKeys,
        },
        // Consentement parental (#61) : statut, dates, version des CGU et
        // adresse MASQUÉE du parent. Ni le hash du jeton (secret), ni
        // l'empreinte de l'adresse du parent (donnée d'un tiers).
        parentalConsents: {
          select: parentalConsentExportSelect,
          orderBy: { requestedAt: "desc" },
          take: EXPORT_LIST_LIMITS.parentalConsents,
        },
        // AdminAuditLog volontairement absent : cf. arbitrages ci-dessus.
        // Totals of the capped lists, to report truncation (#1048).
        _count: {
          select: {
            registrations: true,
            registrationsAsPartner: true,
            partnershipsAsUser1: true,
            partnershipsAsUser2: true,
            partnerRequestsSent: true,
            partnerRequestsReceived: true,
            notifications: true,
            deviceTokens: true,
            notificationPrefs: true,
            trackCorrectionsProposed: true,
            licenseRenewalRequests: true,
            soloTeamMemberships: true,
            clubMemberships: true,
            disciplines: true,
            seatBookings: true,
            submittedTracks: true,
            refreshTokens: true,
            restoreKeys: true,
            parentalConsents: true,
            partnerSearchMessagesSent: true,
            partnerSearchChoicesMade: true,
            partnerSearchBlocksMade: true,
            partnerSearchReportsMade: true,
          },
        },
      },
    });
    if (!user) {
      throw new NotFoundException("Utilisateur introuvable");
    }
    // Tables sans relation Prisma vers User : requêtes dédiées, bornées.
    const [
      results,
      bugReports,
      impersonations,
      healthDataAccesses,
      resultsTotal,
      bugReportsTotal,
      impersonationsTotal,
      healthDataAccessesTotal,
    ] = await Promise.all([
      this.prisma.result.findMany({
        // Held, or as the couple's recognised second member (#652).
        where: { OR: [{ userId }, { partnerUserId: userId }] },
        select: resultExportSelect,
        orderBy: { createdAt: "desc" },
        take: EXPORT_LIST_LIMITS.results,
      }),
      this.prisma.bugReport.findMany({
        where: { userId },
        select: bugReportExportSelect,
        orderBy: { createdAt: "desc" },
        take: EXPORT_LIST_LIMITS.bugReports,
      }),
      // Impersonations ciblant l'utilisateur : rôle de l'auteur, jamais son
      // identité (cf. arbitrages ci-dessus).
      this.prisma.impersonationLog.findMany({
        where: { targetUserId: userId },
        select: impersonationLogExportSelect,
        orderBy: { startedAt: "desc" },
        take: EXPORT_LIST_LIMITS.impersonationsReceived,
      }),
      // Accès à ses données de santé (#732, art. 15) : qualité de l'auteur,
      // jamais son identité. Lu AVANT la trace de cet export, qui figurera
      // donc dans l'export suivant. Rétention 1 an : 500 lignes suffisent.
      this.prisma.healthDataAccessLog.findMany({
        where: { subjectUserId: userId },
        select: healthDataAccessLogExportSelect,
        orderBy: { createdAt: "desc" },
        take: EXPORT_LIST_LIMITS.healthDataAccesses,
      }),
      // Totals of the lists above, to report truncation (#1048).
      this.prisma.result.count({
        where: { OR: [{ userId }, { partnerUserId: userId }] },
      }),
      this.prisma.bugReport.count({ where: { userId } }),
      this.prisma.impersonationLog.count({ where: { targetUserId: userId } }),
      this.prisma.healthDataAccessLog.count({
        where: { subjectUserId: userId },
      }),
    ]);
    // Nom des pistes visées par les propositions : filtré comme partout côté
    // non-admin. L'export ne doit pas démasquer une piste modérée (titre
    // masqué ou piste blacklistée) que l'utilisateur a pu cibler.
    const {
      trackCorrectionsProposed,
      licenseRenewalRequests,
      submittedTracks,
      _count: totals,
      ...rest
    } = user;
    const truncatedLists = truncatedListsOf({
      ...totals,
      results: resultsTotal,
      bugReports: bugReportsTotal,
      impersonationsReceived: impersonationsTotal,
      healthDataAccesses: healthDataAccessesTotal,
    });
    // Each exported medical certificate reading is traced (#63) before the
    // export leaves; no trace, no export.
    await this.healthAccess.record(
      licenseRenewalRequests
        .flatMap((request) => request.documents)
        .filter(
          (document) =>
            document.type === LicenseRenewalDocumentType.MEDICAL_CERTIFICATE,
        )
        .map((document) => ({
          subjectUserId: userId,
          actorUserId: userId,
          actorRole: "OWNER" as const,
          action: "EXPORT" as const,
          resourceType: "MEDICAL_CERTIFICATE" as const,
          resourceId: document.id,
          route: HEALTH_DATA_ACCESS_ROUTES.selfExport,
        })),
    );
    return {
      format: "ffd-connect-export-v1",
      exportedAt: new Date().toISOString(),
      // Capped lists cut to their most recent rows (#1048): list name ->
      // { exported, total }. Empty when the export is complete.
      truncatedLists,
      data: {
        ...rest,
        licenseRenewalRequests: licenseRenewalRequests.map(
          ({ documents, ...request }) => ({
            ...request,
            documents: documents.map((document) => ({
              type: document.type,
              createdAt: document.createdAt,
              ocrData: pickRenewalOcrData(document.type, document.ocrData),
            })),
          }),
        ),
        trackCorrectionsProposed: trackCorrectionsProposed.map(
          ({ track, ...correction }) => ({
            ...correction,
            track: publicTrackName(track),
          }),
        ),
        submittedTracks: submittedTracks.map(
          ({ status, createdAt, ...track }) => ({
            ...publicTrackName(track),
            status,
            createdAt,
          }),
        ),
        // Du JSON `details`, seul le nombre de participants est exporté : le
        // libellé `participant` nomme aussi le partenaire (tiers).
        results: results.map(({ details, ...result }) => ({
          ...result,
          totalParticipants: totalParticipantsOf(details),
        })),
        bugReports,
        // A session never stopped ended when its token expired (#733):
        // endedAt = min(stop, startedAt + 15 min), null while still usable.
        // `actionsCount` (#761): every write of the session, so a list cut
        // at its bound shows as such.
        impersonationsReceived: impersonations.map(
          ({ _count, ...session }) => ({
            ...session,
            endedAt: effectiveImpersonationEnd(session),
            actionsCount: _count.actions,
          }),
        ),
        healthDataAccesses,
      },
    };
  }

  /**
   * Droit à l'oubli (RGPD art. 17) + exigence Apple 5.1.1(v) : suppression
   * de compte in-app. Le mot de passe courant est vérifié (un token volé ne
   * suffit pas), puis le cœur partagé efface tout (AccountDeletionService).
   */
  async deleteMyAccount(userId: string, password: string): Promise<void> {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { id: true, password: true },
    });
    if (!user) {
      throw new NotFoundException("Utilisateur introuvable");
    }
    const passwordValid = await verifyPassword(password, user.password);
    if (!passwordValid) {
      throw wrongPasswordRefusal("Mot de passe incorrect");
    }
    await this.accountDeletion.deleteAccount(userId);
  }

  /**
   * Recherche d'utilisateurs (admin/staff) pour l'impersonation (#545) :
   * par email, prénom, nom ou numéro de licence. Résultat borné, sans secret.
   */
  async searchUsers(query: string) {
    const q = query.trim();
    if (q.length < 2) return [];
    return this.prisma.user.findMany({
      where: {
        OR: [
          { email: { contains: q, mode: "insensitive" } },
          { firstName: { contains: q, mode: "insensitive" } },
          { lastName: { contains: q, mode: "insensitive" } },
          { license: { number: { contains: q, mode: "insensitive" } } },
        ],
      },
      select: {
        id: true,
        email: true,
        firstName: true,
        lastName: true,
        role: true,
        clubName: true,
        license: { select: { number: true } },
      },
      orderBy: { lastName: "asc" },
      take: 20,
    });
  }
}
