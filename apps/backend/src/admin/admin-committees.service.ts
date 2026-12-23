import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { foldSearchText } from "../common/list-filters/search-fold";
import { PrismaService } from "../prisma/prisma.service";
import {
  adminCommitteeSelect,
  committeeClubSelect,
  competitionCommitteeSelect,
  idOnlySelect,
} from "../utils/prisma-selects";
import { AdminAuditService } from "./admin-audit.service";
import { diffFields } from "./admin-audit.util";
import type { AuditAction } from "./dto/admin-audit.dto";
import {
  type AdminCommitteeClubDto,
  type AdminCommitteesDto,
  type CompetitionCommitteeDto,
  COMMITTEE_CLUBS_MAX,
  type CreateCommitteeDto,
  type UpdateCommitteeDto,
} from "./dto/admin-committees.dto";

type Tx = Prisma.TransactionClient;
type Committee = Prisma.CommitteeGetPayload<{
  select: typeof adminCommitteeSelect;
}>;

/** 18 regions and about a hundred departments: a safety bound. */
const COMMITTEES_MAX = 300;
const NOT_EMPTY =
  "Des clubs, des compétitions ou des comités départementaux sont rattachés à ce comité : déplacez-les avant de le supprimer.";

/**
 * Regional and departmental committees and the clubs attached to them (#649).
 * One level of hierarchy: a committee without a parent is regional, the
 * parent of a departmental one is always regional.
 */
@Injectable()
export class AdminCommitteesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AdminAuditService,
  ) {}

  async list(
    db: Tx | PrismaService = this.prisma,
  ): Promise<AdminCommitteesDto> {
    const committees = await this.read(db);
    const unattachedClubCount = await db.club.count({
      where: { committeeId: null },
    });
    return {
      committees: committees.map(({ _count, ...c }) => ({
        ...c,
        clubCount: _count.clubs,
        competitionCount: _count.organizedCompetitions,
      })),
      unattachedClubCount,
    };
  }

  /** Disabled clubs included: they keep their committee. */
  clubs(): Promise<AdminCommitteeClubDto[]> {
    return this.prisma.club.findMany({
      select: committeeClubSelect,
      orderBy: { name: "asc" },
      take: COMMITTEE_CLUBS_MAX,
    });
  }

  async competitionCommittee(
    competitionId: string,
  ): Promise<CompetitionCommitteeDto> {
    const current = await this.organizerOf(this.prisma, competitionId);
    return { committeeId: current?.id ?? null };
  }

  /** Label only: it gives no right on the competition to anyone. */
  async setCompetitionCommittee(
    actorId: string,
    competitionId: string,
    committeeId: string | null,
  ): Promise<CompetitionCommitteeDto> {
    await this.write(async (tx, committees) => {
      const next = committeeId ? this.find(committees, committeeId) : null;
      const current = await this.organizerOf(tx, competitionId);
      if (current?.id === next?.id) return;
      await tx.competition.update({
        where: { id: competitionId },
        data: { organizerCommitteeId: committeeId },
        select: idOnlySelect,
      });
      await this.audit.record(tx, {
        actorId,
        action: "COMPETITION_COMMITTEE_UPDATE",
        targetType: "COMPETITION",
        targetId: competitionId,
        before: { committeeName: current?.name ?? null },
        after: { committeeName: next?.name ?? null },
      });
    });
    return { committeeId };
  }

  create(actorId: string, dto: CreateCommitteeDto) {
    return this.write(async (tx, committees) => {
      if (committees.length >= COMMITTEES_MAX) {
        throw new ConflictException("Nombre maximum de comités atteint");
      }
      this.assertNameFree(committees, dto.name);
      const parent = this.regionalParent(committees, dto.parentId);
      const { id } = await tx.committee.create({
        data: { name: dto.name, parentId: parent?.id ?? null },
        select: idOnlySelect,
      });
      await this.record(tx, actorId, "COMMITTEE_CREATE", id, undefined, {
        committeeName: dto.name,
        parentCommittee: parent?.name ?? null,
      });
    });
  }

  update(actorId: string, id: string, dto: UpdateCommitteeDto) {
    return this.write(async (tx, committees) => {
      const current = this.find(committees, id);
      const name = dto.name ?? current.name;
      this.assertNameFree(committees, name, id);
      const parent =
        dto.parentId === undefined
          ? this.parentOf(committees, current)
          : this.regionalParent(committees, dto.parentId);
      if (parent?.id === id) {
        throw new BadRequestException(
          "Un comité ne peut pas être rattaché à lui-même",
        );
      }
      if (parent && committees.some((c) => c.parentId === id)) {
        throw new ConflictException(
          "Des comités départementaux sont rattachés à ce comité : il doit rester régional.",
        );
      }
      const diff = diffFields(
        {
          committeeName: current.name,
          parentCommittee: this.parentOf(committees, current)?.name,
        },
        { committeeName: name, parentCommittee: parent?.name },
      );
      if (!diff) return;
      await tx.committee.update({
        where: { id },
        data: { name, parentId: parent?.id ?? null },
        select: idOnlySelect,
      });
      // The journal has no page to link to: the row always names its target.
      await this.record(
        tx,
        actorId,
        "COMMITTEE_UPDATE",
        id,
        { committeeName: current.name, ...diff.before },
        { committeeName: name, ...diff.after },
      );
    });
  }

  delete(actorId: string, id: string) {
    return this.write(async (tx, committees) => {
      const { name, _count } = this.find(committees, id);
      if (
        _count.clubs + _count.organizedCompetitions > 0 ||
        committees.some((c) => c.parentId === id)
      ) {
        throw new ConflictException(NOT_EMPTY);
      }
      await tx.committee.delete({ where: { id }, select: idOnlySelect });
      await this.record(
        tx,
        actorId,
        "COMMITTEE_DELETE",
        id,
        { committeeName: name },
        { committeeName: null },
      );
    });
  }

  /** Makes `clubIds` the clubs of the committee: attaches, moves, detaches. */
  setClubs(actorId: string, id: string, clubIds: string[]) {
    return this.write(async (tx, committees) => {
      const { name } = this.find(committees, id);
      const rows = await tx.club.findMany({
        where: { OR: [{ id: { in: clubIds } }, { committeeId: id }] },
        select: committeeClubSelect,
        orderBy: { name: "asc" },
        // At most the clubs asked for, plus those already attached.
        take: 2 * COMMITTEE_CLUBS_MAX,
      });
      const wanted = new Set(clubIds);
      if (rows.filter((c) => wanted.has(c.id)).length !== wanted.size) {
        throw new NotFoundException("Club introuvable");
      }
      const added = rows.filter(
        (c) => wanted.has(c.id) && c.committeeId !== id,
      );
      const removed = rows.filter((c) => !wanted.has(c.id));
      if (added.length + removed.length === 0) return;

      await tx.club.updateMany({
        where: { id: { in: added.map((c) => c.id) } },
        data: { committeeId: id },
      });
      await tx.club.updateMany({
        where: { id: { in: removed.map((c) => c.id) }, committeeId: id },
        data: { committeeId: null },
      });
      await this.record(
        tx,
        actorId,
        "COMMITTEE_CLUBS_UPDATE",
        id,
        { committeeName: name },
        {
          committeeName: name,
          clubsAdded: added.map((c) => c.name),
          clubsRemoved: removed.map((c) => c.name),
        },
      );
    });
  }

  /**
   * Runs one change on the committees read under lock, then answers the new
   * list. Changes are serialized: names and hierarchy are checked against
   * every row.
   */
  private async write(
    change: (tx: Tx, committees: Committee[]) => Promise<void>,
  ): Promise<AdminCommitteesDto> {
    try {
      return await this.prisma.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT id FROM "Committee" ORDER BY id FOR UPDATE`;
        await change(tx, await this.read(tx));
        return this.list(tx);
      });
    } catch (error) {
      // Two creations of the same name at once: the lock does not see new rows.
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === "P2002"
      ) {
        throw new ConflictException("Un comité porte déjà ce nom");
      }
      throw error;
    }
  }

  private async organizerOf(db: Tx | PrismaService, competitionId: string) {
    const competition = await db.competition.findUnique({
      where: { id: competitionId },
      select: competitionCommitteeSelect,
    });
    if (!competition) throw new NotFoundException("Compétition introuvable");
    return competition.organizerCommittee;
  }

  private read(db: Tx | PrismaService): Promise<Committee[]> {
    return db.committee.findMany({
      select: adminCommitteeSelect,
      orderBy: { name: "asc" },
      take: COMMITTEES_MAX,
    });
  }

  private find(committees: Committee[], id: string): Committee {
    const committee = committees.find((c) => c.id === id);
    if (!committee) throw new NotFoundException("Comité introuvable");
    return committee;
  }

  private parentOf(committees: Committee[], { parentId }: Committee) {
    return committees.find((c) => c.id === parentId);
  }

  private regionalParent(committees: Committee[], parentId?: string | null) {
    if (!parentId) return undefined;
    const parent = this.find(committees, parentId);
    if (parent.parentId) {
      throw new BadRequestException(
        "Un comité départemental se rattache à un comité régional",
      );
    }
    return parent;
  }

  /** Ignores case and accents: "Ile-de-France" is "Île-de-France". */
  private assertNameFree(
    committees: Committee[],
    name: string,
    exceptId?: string,
  ): void {
    const key = foldSearchText(name);
    if (
      committees.some(
        (c) => c.id !== exceptId && foldSearchText(c.name) === key,
      )
    ) {
      throw new ConflictException("Un comité porte déjà ce nom");
    }
  }

  private record(
    tx: Tx,
    actorId: string,
    action: AuditAction,
    targetId: string,
    before: Record<string, unknown> | undefined,
    after: Record<string, unknown>,
  ): Promise<void> {
    return this.audit.record(tx, {
      actorId,
      action,
      targetType: "COMMITTEE",
      targetId,
      before,
      after,
    });
  }
}
