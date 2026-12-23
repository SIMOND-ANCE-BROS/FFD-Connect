import type { DanceTempo } from "@ffd-connect/shared";
import { Injectable, NotFoundException } from "@nestjs/common";
import { Prisma, TrackCorrectionStatus } from "@prisma/client";
import { PaginationParamsDto } from "../common/dto/pagination-params.dto";
import { type SortOrder } from "../common/dto/sort-params";
import { createPaginatedResponse } from "../common/utils/pagination.util";
import { readDances } from "../disciplines/dances";
import { PrismaService } from "../prisma/prisma.service";
import { TracksService } from "../tracks/tracks.service";
import {
  trackCorrectionAdminSelect,
  trackCorrectionMineSelect,
} from "../utils/prisma-selects";
import {
  MyTrackCorrectionPageDto,
  TrackCorrectionAdminDto,
  TrackCorrectionAdminPageDto,
} from "./dto/track-correction-response.dto";
import { listFiltersWhere } from "../common/list-filters/list-filters";
import {
  ListTrackCorrectionsQueryDto,
  TRACK_CORRECTION_FILTER_COLUMNS,
  type TrackCorrectionSortField,
} from "./dto/track-correction.dto";
import {
  toAdminDto,
  toMineDto,
  TrackCorrectionAdminRow,
} from "./track-correction.mapper";
import { foldSearchText } from "../common/list-filters/search-fold";

const DEFAULT_SKIP = 0;
const DEFAULT_TAKE = 10;

type CorrectionOrder = Prisma.TrackCorrectionOrderByWithRelationInput;
const CORRECTION_ORDERS: Record<
  TrackCorrectionSortField,
  (o: SortOrder) => CorrectionOrder[]
> = {
  createdAt: (o) => [{ createdAt: o }, { id: o }],
  reason: (o) => [{ reason: o }, { createdAt: "asc" }, { id: o }],
  track: (o) => [{ track: { title: o } }, { createdAt: "asc" }, { id: o }],
};

/** Case- and accent-insensitive search (#566) on the track title OR artist (admin view: real title). */
const trackSearchWhere = (q: string): Prisma.TrackWhereInput => ({
  OR: [
    { titleSearch: { contains: foldSearchText(q), mode: "insensitive" } },
    { artistSearch: { contains: foldSearchText(q), mode: "insensitive" } },
  ],
});

/**
 * Lectures des propositions de correction : file de modération (ADMIN),
 * propositions de l'appelant et compteur pour le badge admin.
 */
@Injectable()
export class TrackCorrectionsQueryService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly tracksService: TracksService,
  ) {}

  /**
   * Vue admin d'une ligne, avec le MPM qui résultera d'une validation telle
   * quelle — même règle que TracksService.updateTrack, pour que l'admin voie
   * le recalcul silencieux d'un changement de danse seul.
   */
  private toAdmin(
    row: TrackCorrectionAdminRow,
    dances: readonly DanceTempo[],
  ): TrackCorrectionAdminDto {
    const bpm = this.tracksService.bpmForPatch(
      row.track.rawBpm,
      {
        bpm: row.proposedBpm ?? undefined,
        style: row.proposedStyle ?? undefined,
      },
      row.track.style,
      dances,
    );
    return toAdminDto(row, bpm ?? row.track.bpm);
  }

  /**
   * File de modération. Les propositions EN ATTENTE sont servies de la plus
   * ancienne à la plus récente (premier arrivé, premier traité) ; l'historique
   * (validées/refusées/toutes) de la plus récente à la plus ancienne.
   */
  async listForAdmin(
    query: ListTrackCorrectionsQueryDto,
  ): Promise<TrackCorrectionAdminPageDto> {
    const skip = query.skip ?? DEFAULT_SKIP;
    const take = query.take ?? DEFAULT_TAKE;
    // Without reason/q/trackId the where is exactly the one of lot 1 (mobile contract).
    const where: Prisma.TrackCorrectionWhereInput = {
      ...(query.status && { status: query.status }),
      ...(query.reason &&
        query.reason.length > 0 && { reason: { in: query.reason } }),
      ...(query.q && { track: trackSearchWhere(query.q) }),
      ...(query.trackId && { trackId: query.trackId }),
      ...(query.filters?.length && {
        AND: listFiltersWhere(TRACK_CORRECTION_FILTER_COLUMNS, query.filters),
      }),
    };
    // A column sort from the back-office (#443) replaces the queue order.
    const orderBy: CorrectionOrder | CorrectionOrder[] = query.sortBy
      ? CORRECTION_ORDERS[query.sortBy](query.sortOrder ?? "asc")
      : {
          createdAt:
            query.status === TrackCorrectionStatus.PENDING ? "asc" : "desc",
        };

    const [total, rows, dances] = await Promise.all([
      this.prisma.trackCorrection.count({ where }),
      this.prisma.trackCorrection.findMany({
        where,
        orderBy,
        skip,
        take,
        select: trackCorrectionAdminSelect,
      }),
      readDances(this.prisma),
    ]);

    return createPaginatedResponse(
      rows.map((row) => this.toAdmin(row, dances)),
      total,
      skip,
      take,
    );
  }

  /** Une proposition, vue administrateur (réponse de approve/reject). */
  async findOneForAdmin(id: string): Promise<TrackCorrectionAdminDto> {
    const row = await this.prisma.trackCorrection.findUnique({
      where: { id },
      select: trackCorrectionAdminSelect,
    });
    if (!row) {
      throw new NotFoundException(`Track correction ${id} not found`);
    }
    return this.toAdmin(row, await readDances(this.prisma));
  }

  /** Les propositions de l'appelant, de la plus récente à la plus ancienne. */
  async listMine(
    userId: string,
    pagination: PaginationParamsDto,
  ): Promise<MyTrackCorrectionPageDto> {
    const skip = pagination.skip ?? DEFAULT_SKIP;
    const take = pagination.take ?? DEFAULT_TAKE;
    const where: Prisma.TrackCorrectionWhereInput = { proposedById: userId };

    const [total, rows] = await Promise.all([
      this.prisma.trackCorrection.count({ where }),
      this.prisma.trackCorrection.findMany({
        where,
        orderBy: { createdAt: "desc" },
        skip,
        take,
        select: trackCorrectionMineSelect,
      }),
    ]);

    return createPaginatedResponse(rows.map(toMineDto), total, skip, take);
  }

  /** Nombre de propositions en attente (badge de l'écran de modération). */
  async countPending(): Promise<number> {
    return this.prisma.trackCorrection.count({
      where: { status: TrackCorrectionStatus.PENDING },
    });
  }
}
