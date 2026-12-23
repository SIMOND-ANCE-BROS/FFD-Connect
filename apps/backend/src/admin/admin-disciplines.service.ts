import { DANCE_CAPABILITIES, isDanceCapability } from "@ffd-connect/shared";
import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { DEFAULT_CLUB_DOMAIN_CODE } from "../disciplines/club-disciplines";
import { knownCapabilities } from "../disciplines/dance-capabilities";
import { DANCE_DOMAIN_CATALOG_MAX } from "../disciplines/discipline-catalog.query-service";
import {
  normalizeAliases,
  toAlias,
  toCode,
} from "../disciplines/discipline-naming";
import { PrismaService } from "../prisma/prisma.service";
import {
  adminDanceDomainSelect,
  DISCIPLINE_CATALOG_MAX_PER_DOMAIN,
  idOnlySelect,
} from "../utils/prisma-selects";
import { AdminAuditService } from "./admin-audit.service";
import { diffFields } from "./admin-audit.util";
import type { AuditAction, AuditTargetType } from "./dto/admin-audit.dto";
import type {
  AdminDisciplineCatalogDto,
  CreateDanceDomainDto,
  CreateDisciplineDto,
  UpdateDanceDomainDto,
  UpdateDisciplineDto,
} from "./dto/admin-disciplines.dto";

type Tx = Prisma.TransactionClient;
type Domain = Prisma.DanceDomainGetPayload<{
  select: typeof adminDanceDomainSelect;
}>;

/** `items` with the one of `id` moved to the 1-based rank `position`. */
function moved<T extends { id: string }>(
  items: readonly T[],
  id: string,
  position: number,
): T[] {
  const item = items.filter((i) => i.id === id);
  const others = items.filter((i) => i.id !== id);
  return [
    ...others.slice(0, position - 1),
    ...item,
    ...others.slice(position - 1),
  ];
}

/** Same set, same value: ticking order must not count as a change. */
const inListOrder = (capabilities: readonly string[]): string[] =>
  DANCE_CAPABILITIES.filter((c) => capabilities.includes(c));

const rankOf = (items: readonly { id: string }[], id: string) =>
  items.findIndex((i) => i.id === id) + 1;

/**
 * Management of the catalog of dance domains and disciplines (ADR-0026,
 * #1027). Codes are derived from the first label and never change: the code
 * and the API rely on them.
 */
@Injectable()
export class AdminDisciplinesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AdminAuditService,
  ) {}

  async getCatalog(
    db: Tx | PrismaService = this.prisma,
  ): Promise<AdminDisciplineCatalogDto> {
    const domains = await this.readDomains(db);
    return {
      domains: domains.map((domain) => ({
        id: domain.id,
        code: domain.code,
        label: domain.label,
        capabilities: knownCapabilities(domain.capabilities),
        disciplines: domain.disciplines.map((d) => ({
          id: d.id,
          code: d.code,
          label: d.label,
          active: d.active,
          aliases: d.aliases,
          clubCount: d._count.clubs,
          userCount: d._count.users,
        })),
      })),
    };
  }

  createDomain(actorId: string, dto: CreateDanceDomainDto) {
    return this.write(async (tx, domains) => {
      if (domains.length >= DANCE_DOMAIN_CATALOG_MAX) {
        throw new ConflictException("Nombre maximum de domaines atteint");
      }
      this.assertDomainLabelFree(domains, dto.label);
      const data = {
        code: this.newCode(
          dto.label,
          domains.map((d) => d.code),
        ),
        label: dto.label,
        capabilities: inListOrder(dto.capabilities),
      };
      const { id } = await tx.danceDomain.create({
        data: { ...data, position: this.nextPosition(domains) },
        select: idOnlySelect,
      });
      await this.record(tx, actorId, "DANCE_DOMAIN_CREATE", id, {}, data);
    });
  }

  updateDomain(actorId: string, id: string, dto: UpdateDanceDomainDto) {
    return this.write(async (tx, domains) => {
      const domain = this.findDomain(domains, id);
      if (dto.label !== undefined) {
        this.assertDomainLabelFree(domains, dto.label, id);
      }
      const data = {
        ...(dto.label !== undefined && { label: dto.label }),
        ...(dto.capabilities && {
          capabilities: [
            ...inListOrder(dto.capabilities),
            // Written by a newer revision (rollback): not ours to drop.
            ...domain.capabilities.filter((c) => !isDanceCapability(c)),
          ],
        }),
      };
      await tx.danceDomain.update({
        where: { id },
        data,
        select: idOnlySelect,
      });

      const ordered =
        dto.position === undefined ? domains : moved(domains, id, dto.position);
      if (dto.position !== undefined) {
        for (const [index, { id: domainId }] of ordered.entries()) {
          await tx.danceDomain.update({
            where: { id: domainId },
            data: { position: index + 1 },
            select: idOnlySelect,
          });
        }
      }
      await this.record(
        tx,
        actorId,
        "DANCE_DOMAIN_UPDATE",
        id,
        { ...domain, position: rankOf(domains, id) },
        { ...data, position: rankOf(ordered, id) },
      );
    });
  }

  deleteDomain(actorId: string, id: string) {
    return this.write(async (tx, domains) => {
      const { code, label, capabilities, disciplines } = this.findDomain(
        domains,
        id,
      );
      if (code === DEFAULT_CLUB_DOMAIN_CODE) {
        throw new ConflictException(
          "Ce domaine est appliqué par défaut : il ne peut pas être supprimé.",
        );
      }
      if (disciplines.length > 0) {
        throw new ConflictException(
          "Ce domaine contient des disciplines : il ne peut pas être supprimé.",
        );
      }
      await tx.danceDomain.delete({ where: { id }, select: idOnlySelect });
      await this.record(
        tx,
        actorId,
        "DANCE_DOMAIN_DELETE",
        id,
        { code, label, capabilities },
        { code: null, label: null, capabilities: null },
      );
    });
  }

  createDiscipline(actorId: string, dto: CreateDisciplineDto) {
    return this.write(async (tx, domains) => {
      const domain = this.findDomain(domains, dto.domainId);
      if (domain.disciplines.length >= DISCIPLINE_CATALOG_MAX_PER_DOMAIN) {
        throw new ConflictException("Nombre maximum de disciplines atteint");
      }
      const data = {
        code: this.newCode(
          dto.label,
          domains.flatMap((d) => d.disciplines).map((d) => d.code),
        ),
        label: dto.label,
        aliases: normalizeAliases([dto.label, ...dto.aliases]),
      };
      this.assertAliasesFree(domains, data.aliases);
      const { id } = await tx.discipline.create({
        data: {
          ...data,
          domainId: domain.id,
          position: this.nextPosition(domain.disciplines),
        },
        select: idOnlySelect,
      });
      await this.record(
        tx,
        actorId,
        "DISCIPLINE_CREATE",
        id,
        {},
        { ...data, domain: domain.label },
      );
    });
  }

  updateDiscipline(actorId: string, id: string, dto: UpdateDisciplineDto) {
    return this.write(async (tx, domains) => {
      const { domain, discipline } = this.findDiscipline(domains, id);
      if (
        dto.active === false &&
        domain.code === DEFAULT_CLUB_DOMAIN_CODE &&
        !domain.disciplines.some((d) => d.active && d.id !== id)
      ) {
        throw new ConflictException(
          "Ce domaine est appliqué par défaut : il doit garder une discipline active.",
        );
      }
      const data = {
        ...(dto.label !== undefined && { label: dto.label }),
        ...(dto.active !== undefined && { active: dto.active }),
        // The current label is always recognized, whatever the aliases sent.
        ...((dto.label !== undefined || dto.aliases) && {
          aliases: normalizeAliases([
            ...(dto.aliases ?? discipline.aliases),
            dto.label ?? discipline.label,
          ]),
        }),
      };
      if (data.aliases) this.assertAliasesFree(domains, data.aliases, id);
      await tx.discipline.update({ where: { id }, data, select: idOnlySelect });

      const siblings = domain.disciplines;
      const ordered =
        dto.position === undefined
          ? siblings
          : moved(siblings, id, dto.position);
      if (dto.position !== undefined) {
        for (const [index, { id: disciplineId }] of ordered.entries()) {
          await tx.discipline.update({
            where: { id: disciplineId },
            data: { position: index + 1 },
            select: idOnlySelect,
          });
        }
      }
      await this.record(
        tx,
        actorId,
        "DISCIPLINE_UPDATE",
        id,
        { ...discipline, position: rankOf(siblings, id) },
        { ...data, position: rankOf(ordered, id) },
      );
    });
  }

  deleteDiscipline(actorId: string, id: string) {
    return this.write(async (tx, domains) => {
      const { domain, discipline } = this.findDiscipline(domains, id);
      if (domain.code === DEFAULT_CLUB_DOMAIN_CODE) {
        throw new ConflictException(
          "Les disciplines de ce domaine sont appliquées par défaut : désactivez-la plutôt que de la supprimer.",
        );
      }
      const { clubs, users, events } = discipline._count;
      if (clubs + users + events > 0) {
        throw new ConflictException(
          "Cette discipline est utilisée : désactivez-la plutôt que de la supprimer.",
        );
      }
      await tx.discipline.delete({ where: { id }, select: idOnlySelect });
      await this.record(
        tx,
        actorId,
        "DISCIPLINE_DELETE",
        id,
        { code: discipline.code, label: discipline.label },
        { code: null, label: null },
      );
    });
  }

  /**
   * Runs one change on the catalog read under lock, then answers the new
   * catalog. Changes are serialized: codes, aliases and ranks are checked
   * against every row.
   */
  private async write(
    change: (tx: Tx, domains: Domain[]) => Promise<void>,
  ): Promise<AdminDisciplineCatalogDto> {
    try {
      return await this.prisma.$transaction(async (tx) => {
        // NO KEY: does not block the foreign keys of `Discipline`.
        await tx.$queryRaw`SELECT id FROM "DanceDomain" ORDER BY id FOR NO KEY UPDATE`;
        await change(tx, await this.readDomains(tx));
        return this.getCatalog(tx);
      });
    } catch (error) {
      // A club or a dancer took the discipline between the check and the delete.
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === "P2003"
      ) {
        throw new ConflictException(
          "Cette discipline est utilisée : désactivez-la plutôt que de la supprimer.",
        );
      }
      throw error;
    }
  }

  private readDomains(db: Tx | PrismaService): Promise<Domain[]> {
    return db.danceDomain.findMany({
      select: adminDanceDomainSelect,
      orderBy: [{ position: "asc" }, { code: "asc" }],
      take: DANCE_DOMAIN_CATALOG_MAX,
    });
  }

  private findDomain(domains: Domain[], id: string): Domain {
    const domain = domains.find((d) => d.id === id);
    if (!domain) throw new NotFoundException("Domaine introuvable");
    return domain;
  }

  private findDiscipline(domains: Domain[], id: string) {
    for (const domain of domains) {
      const discipline = domain.disciplines.find((d) => d.id === id);
      if (discipline) return { domain, discipline };
    }
    throw new NotFoundException("Discipline introuvable");
  }

  private nextPosition(items: readonly { position: number }[]): number {
    return Math.max(0, ...items.map((i) => i.position)) + 1;
  }

  private newCode(label: string, taken: readonly string[]): string {
    const code = toCode(label);
    if (!code) {
      throw new BadRequestException("Le nom doit contenir des lettres");
    }
    if (taken.includes(code)) {
      throw new ConflictException(`Le code ${code} existe déjà`);
    }
    return code;
  }

  private assertDomainLabelFree(
    domains: Domain[],
    label: string,
    exceptId?: string,
  ): void {
    const key = toAlias(label);
    if (domains.some((d) => d.id !== exceptId && toAlias(d.label) === key)) {
      throw new ConflictException(`Le domaine « ${label} » existe déjà`);
    }
  }

  /** One spelling must designate one discipline, inactive ones included. */
  private assertAliasesFree(
    domains: Domain[],
    aliases: readonly string[],
    exceptId?: string,
  ): void {
    for (const other of domains.flatMap((d) => d.disciplines)) {
      if (other.id === exceptId) continue;
      const shared = other.aliases.find((a) => aliases.includes(a));
      if (shared) {
        throw new ConflictException(
          `« ${shared} » désigne déjà la discipline « ${other.label} »`,
        );
      }
    }
  }

  /** Logs the fields that changed; nothing when the save is identical. */
  private async record(
    tx: Tx,
    actorId: string,
    action: AuditAction,
    targetId: string,
    before: Record<string, unknown>,
    after: Record<string, unknown>,
  ): Promise<void> {
    const diff = diffFields(before, after);
    if (!diff) return;
    // An update names its target: the journal has no page to link to.
    const target = "code" in after ? {} : { code: before.code };
    const targetType: AuditTargetType = action.startsWith("DANCE_DOMAIN")
      ? "DANCE_DOMAIN"
      : "DISCIPLINE";
    await this.audit.record(tx, {
      actorId,
      action,
      targetType,
      targetId,
      before: { ...target, ...diff.before },
      after: { ...target, ...diff.after },
    });
  }
}
