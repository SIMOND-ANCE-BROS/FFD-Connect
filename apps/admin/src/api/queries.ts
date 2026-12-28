import { type QueryClient, queryOptions } from '@tanstack/react-query';
import {
  adminAnnouncementsControllerCountAudience,
  adminAnnouncementsControllerList,
  adminClubDisciplinesControllerGetClubDisciplines,
  adminControllerAuditLog,
  adminControllerClubOptions,
  adminControllerGetClub,
  adminControllerGetUser,
  adminControllerListClubs,
  adminControllerListUsers,
  adminControllerReferenceData,
  adminCommitteesControllerClubs,
  adminCommitteesControllerCompetitionCommittee,
  adminCommitteesControllerList,
  adminDisciplinesControllerGetCatalog,
  adminLicenseClaimsControllerDetail,
  adminLicenseClaimsControllerList,
  adminPartnerSearchControllerPhotos,
  adminPartnerSearchControllerReport,
  adminPartnerSearchControllerReports,
  adminLicenseRenewalsControllerDetail,
  adminLicenseRenewalsControllerList,
  adminSearchControllerSearch,
  adminStatsControllerGet,
  adminRefundsDueControllerList,
  adminUsageControllerGet,
  healthDataAccessLogControllerList,
  adminTracksControllerFindOne,
  adminTracksControllerList,
  adminTopTurnierControllerStatus,
  adminCompetitionsControllerResultsStatusList,
  competitionsControllerFindAll,
  competitionsControllerFindOne,
  competitionsControllerGetProgram,
  disciplinesControllerGetCatalog,
  trackCorrectionsControllerFindOne,
  trackCorrectionsControllerList,
  trackCorrectionsControllerPendingCount,
} from './generated/sdk.gen';
import type {
  AdminAnnouncementsControllerCountAudienceData,
  AdminControllerAuditLogData,
  AdminControllerListClubsData,
  AdminControllerListUsersData,
  AdminLicenseClaimsControllerListData,
  AdminPartnerSearchControllerPhotosData,
  AdminPartnerSearchControllerReportsData,
  AdminLicenseRenewalsControllerListData,
  AdminRefundsDueControllerListData,
  AdminTracksControllerListData,
  CompetitionsControllerFindAllData,
  HealthDataAccessLogControllerListData,
  TrackCorrectionsControllerListData,
} from './generated/types.gen';
import { toCompetitionSummary } from '../lib/competitions';
import type { StatsPeriod } from '../lib/stats';
import type { UsagePeriod, UsageSpace } from '../lib/usage';

export type AnnouncementAudience = NonNullable<
  AdminAnnouncementsControllerCountAudienceData['query']
>;
export type UsersFilter = NonNullable<AdminControllerListUsersData['query']>;
export type ClubsFilter = NonNullable<AdminControllerListClubsData['query']>;
export type AuditFilter = NonNullable<AdminControllerAuditLogData['query']>;
export type ModerationFilter = NonNullable<TrackCorrectionsControllerListData['query']>;
export type TracksFilter = NonNullable<AdminTracksControllerListData['query']>;
export type LicenseRenewalsFilter = NonNullable<AdminLicenseRenewalsControllerListData['query']>;
export type PartnerPhotosFilter = NonNullable<AdminPartnerSearchControllerPhotosData['query']>;
export type PartnerReportsFilter = NonNullable<AdminPartnerSearchControllerReportsData['query']>;
export type LicenseClaimsFilter = NonNullable<AdminLicenseClaimsControllerListData['query']>;
export type RefundsDueFilter = NonNullable<AdminRefundsDueControllerListData['query']>;
export type HealthAccessFilter = NonNullable<HealthDataAccessLogControllerListData['query']>;

/** Throws so React Query surfaces the error state (the generated client never throws). */
export async function unwrap<T>(p: Promise<{ data?: T; error?: unknown }>): Promise<T> {
  const { data, error } = await p;
  if (error !== undefined || data === undefined) {
    throw error ?? new Error('Réponse vide');
  }
  return data;
}

export const usersQuery = (q: UsersFilter) =>
  queryOptions({
    queryKey: ['admin', 'users', q],
    queryFn: () => unwrap(adminControllerListUsers({ query: q })),
  });

export const userQuery = (id: string) =>
  queryOptions({
    queryKey: ['admin', 'user', id],
    queryFn: () => unwrap(adminControllerGetUser({ path: { id } })),
  });

/** History of the announcements (#648), newest first. */
export const announcementsQuery = (q: { skip: number; take: number }) =>
  queryOptions({
    queryKey: ['admin', 'announcements', 'list', q],
    queryFn: () => unwrap(adminAnnouncementsControllerList({ query: q })),
    refetchOnWindowFocus: false,
  });

/** How many accounts an announcement would reach (#648). */
export const announcementAudienceQuery = (audience: AnnouncementAudience) =>
  queryOptions({
    queryKey: ['admin', 'announcements', 'audience', audience],
    queryFn: () => unwrap(adminAnnouncementsControllerCountAudience({ query: audience })),
    refetchOnWindowFocus: false,
  });

/** Active clubs for selects, plus `includeId` (the current value) even if disabled. */
export const clubOptionsQuery = (includeId?: string | null) =>
  queryOptions({
    queryKey: ['admin', 'clubs', 'options', includeId ?? null],
    queryFn: () =>
      unwrap(adminControllerClubOptions(includeId ? { query: { includeId } } : undefined)),
    staleTime: 5 * 60_000,
  });

/** Disciplines and capabilities of a club (#1025). */
export const clubDisciplinesQuery = (id: string) =>
  queryOptions({
    queryKey: ['admin', 'club-disciplines', id],
    queryFn: () => unwrap(adminClubDisciplinesControllerGetClubDisciplines({ path: { id } })),
  });

/**
 * Whole catalogue of dance domains and disciplines, inactive ones included
 * (#1027). Not the public one: browsers keep that answer for an hour, so a
 * discipline just added could not be given to a club.
 */
export const disciplineCatalogQuery = queryOptions({
  queryKey: ['admin', 'disciplines'],
  queryFn: () => unwrap(adminDisciplinesControllerGetCatalog()),
});

/** Regional and departmental committees (#649). */
export const committeesQuery = queryOptions({
  queryKey: ['admin', 'committees'],
  queryFn: () => unwrap(adminCommitteesControllerList()),
});

/** Every club with its committee, to attach clubs (#649). */
export const committeeClubsQuery = queryOptions({
  queryKey: ['admin', 'committee-clubs'],
  queryFn: () => unwrap(adminCommitteesControllerClubs()),
});

/** Committee that organises a competition (#649). */
export const competitionCommitteeQuery = (id: string) =>
  queryOptions({
    queryKey: ['admin', 'competitions', 'committee', id],
    queryFn: () =>
      unwrap(adminCommitteesControllerCompetitionCommittee({ path: { competitionId: id } })),
  });

/** Dances of the catalog with their tempo rules (#1028), in display order. */
export const dancesQuery = queryOptions({
  queryKey: ['admin', 'dances'],
  queryFn: async () => {
    const { domains } = await unwrap(disciplinesControllerGetCatalog());
    return domains.flatMap((domain) => domain.disciplines.flatMap(({ dances }) => dances));
  },
  staleTime: Infinity,
});

export const referenceQuery = queryOptions({
  queryKey: ['admin', 'reference'],
  queryFn: () => unwrap(adminControllerReferenceData()),
  staleTime: Infinity,
});

export const auditQuery = (q: AuditFilter) =>
  queryOptions({
    queryKey: ['admin', 'audit', q],
    queryFn: () => unwrap(adminControllerAuditLog({ query: q })),
  });

/** For endpoints answering 204 (no body): rejects with the parsed error body, resolves otherwise. */
export async function ensureOk(
  p: Promise<{ error?: unknown; response?: Response }>,
): Promise<void> {
  const { error, response } = await p;
  if (error !== undefined || !response?.ok) {
    throw error ?? new Error('Requête refusée');
  }
}

/** People, clubs and competitions for the search field of every page (#1423). */
export const globalSearchQuery = (q: string) =>
  queryOptions({
    queryKey: ['admin', 'search', q],
    queryFn: () => unwrap(adminSearchControllerSearch({ query: { q } })),
  });

export const clubsQuery = (q: ClubsFilter) =>
  queryOptions({
    queryKey: ['admin', 'clubs', 'list', q],
    queryFn: () => unwrap(adminControllerListClubs({ query: q })),
  });

export const clubQuery = (id: string) =>
  queryOptions({
    queryKey: ['admin', 'club', id],
    queryFn: () => unwrap(adminControllerGetClub({ path: { id } })),
  });

export const moderationListQuery = (q: ModerationFilter) =>
  queryOptions({
    queryKey: ['admin', 'moderation', 'list', q],
    queryFn: () => unwrap(trackCorrectionsControllerList({ query: q })),
  });

/**
 * Pending proposals, for the menu badge. Refetched on navigation and after a
 * decision only: no refetchInterval, the backend scales to zero.
 */
export const pendingCountQuery = queryOptions({
  queryKey: ['admin', 'moderation', 'pending-count'],
  queryFn: () => unwrap(trackCorrectionsControllerPendingCount()),
  // Never wake the scale-to-zero backend on a refocus, a reconnect or a retry.
  refetchOnWindowFocus: false,
  refetchOnReconnect: false,
  retry: false,
});

/**
 * TEMPORARY (#801): is the list of recent TopTurnier competitions available
 * here? Configuration only — the API never contacts the site for it. Read
 * once per session for the menu.
 */
export const topTurnierStatusQuery = queryOptions({
  queryKey: ['admin', 'topturnier', 'status'],
  queryFn: () => unwrap(adminTopTurnierControllerStatus()),
  staleTime: Infinity,
  refetchOnWindowFocus: false,
  refetchOnReconnect: false,
  retry: false,
});

export const correctionQuery = (id: string) =>
  queryOptions({
    queryKey: ['admin', 'moderation', 'item', id],
    queryFn: () => unwrap(trackCorrectionsControllerFindOne({ path: { id } })),
    // Same as the badge: a refocus, a reconnect or a retry would wake the scale-to-zero backend.
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
    retry: false,
  });

/**
 * Track catalogue. Same rule as the moderation queries: a refocus, a
 * reconnect or a retry would wake the scale-to-zero backend.
 */
export const tracksQuery = (q: TracksFilter) =>
  queryOptions({
    queryKey: ['admin', 'tracks', 'list', q],
    queryFn: () => unwrap(adminTracksControllerList({ query: q })),
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
    retry: false,
  });

export const trackQuery = (id: string) =>
  queryOptions({
    queryKey: ['admin', 'tracks', 'item', id],
    queryFn: () => unwrap(adminTracksControllerFindOne({ path: { id } })),
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
    retry: false,
  });

/** Stats are computed on demand: no refetch on focus or reconnect, no retry (lot 4). */
export const statsQuery = (period: StatsPeriod) =>
  queryOptions({
    queryKey: ['admin', 'stats', period],
    queryFn: () => unwrap(adminStatsControllerGet({ query: { period } })),
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
    retry: false,
  });

/** Usage is computed on demand: no refetch on focus or reconnect, no retry (lot 5). */
export const usageQuery = (period: UsagePeriod, space?: UsageSpace) =>
  queryOptions({
    queryKey: ['admin', 'usage', period, space ?? 'ALL'],
    queryFn: () =>
      unwrap(adminUsageControllerGet({ query: space ? { period, space } : { period } })),
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
    retry: false,
  });

/**
 * Licence renewals (#267). Same rule as moderation: a refocus, a reconnect
 * or a retry would wake the scale-to-zero backend.
 */
export const licenseRenewalsQuery = (q: LicenseRenewalsFilter) =>
  queryOptions({
    queryKey: ['admin', 'license-renewals', 'list', q],
    queryFn: () => unwrap(adminLicenseRenewalsControllerList({ query: q })),
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
    retry: false,
  });

/** Each read of the detail is audited server-side (LICENSE_RENEWAL_VIEW). */
export const licenseRenewalQuery = (id: string) =>
  queryOptions({
    queryKey: ['admin', 'license-renewals', 'item', id],
    queryFn: () => unwrap(adminLicenseRenewalsControllerDetail({ path: { id } })),
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
    retry: false,
  });

/**
 * Requests waiting for a decision, for the menu badge: the total of a
 * one-row page (the API has no count route). Refetched on navigation and
 * after a decision only.
 */
export const pendingRenewalsCountQuery = queryOptions({
  queryKey: ['admin', 'license-renewals', 'pending-count'],
  queryFn: async () => {
    const page = await unwrap(
      adminLicenseRenewalsControllerList({ query: { status: 'PENDING', take: 1 } }),
    );
    return { count: page.meta.total };
  },
  refetchOnWindowFocus: false,
  refetchOnReconnect: false,
  retry: false,
});

/** Licence proofs (#987). Same rule as the renewals: nothing wakes the backend. */
export const licenseClaimsQuery = (q: LicenseClaimsFilter) =>
  queryOptions({
    queryKey: ['admin', 'license-claims', 'list', q],
    queryFn: () => unwrap(adminLicenseClaimsControllerList({ query: q })),
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
    retry: false,
  });

/** Each read of the detail is audited server-side (LICENSE_CLAIM_VIEW). */
export const licenseClaimQuery = (id: string) =>
  queryOptions({
    queryKey: ['admin', 'license-claims', 'item', id],
    queryFn: () => unwrap(adminLicenseClaimsControllerDetail({ path: { id } })),
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
    retry: false,
  });

/** Proofs waiting for a decision, for the menu badge (total of a one-row page). */
export const pendingClaimsCountQuery = queryOptions({
  queryKey: ['admin', 'license-claims', 'pending-count'],
  queryFn: async () => {
    const page = await unwrap(
      adminLicenseClaimsControllerList({ query: { status: 'PENDING', take: 1 } }),
    );
    return { count: page.meta.total };
  },
  refetchOnWindowFocus: false,
  refetchOnReconnect: false,
  retry: false,
});

/** Partner search (#8). Same rule: read on open, never polled. */
const PARTNER_READ = {
  refetchOnWindowFocus: false,
  refetchOnReconnect: false,
  retry: false,
} as const;

/** Photos waiting for a yes, oldest first. */
export const partnerPhotosQuery = (q: PartnerPhotosFilter) =>
  queryOptions({
    queryKey: ['admin', 'partner-search', 'photos', q],
    queryFn: () => unwrap(adminPartnerSearchControllerPhotos({ query: q })),
    ...PARTNER_READ,
  });

export const partnerReportsQuery = (q: PartnerReportsFilter) =>
  queryOptions({
    queryKey: ['admin', 'partner-search', 'reports', q],
    queryFn: () => unwrap(adminPartnerSearchControllerReports({ query: q })),
    ...PARTNER_READ,
  });

/** Each read is audited server-side (PARTNER_REPORT_VIEW). */
export const partnerReportQuery = (id: string) =>
  queryOptions({
    queryKey: ['admin', 'partner-search', 'report', id],
    queryFn: () => unwrap(adminPartnerSearchControllerReport({ path: { id } })),
    ...PARTNER_READ,
  });

/** Photos and reports waiting, for the menu badge. */
export const pendingPartnerCountQuery = queryOptions({
  queryKey: ['admin', 'partner-search', 'pending-count'],
  queryFn: async () => {
    const [photos, reports] = await Promise.all([
      unwrap(adminPartnerSearchControllerPhotos({ query: { take: 1 } })),
      unwrap(adminPartnerSearchControllerReports({ query: { status: 'OPEN', take: 1 } })),
    ]);
    return { count: photos.meta.total + reports.meta.total };
  },
  ...PARTNER_READ,
});

/**
 * Refunds owed by every club (#627). Same rule as moderation: a refocus, a
 * reconnect or a retry would wake the scale-to-zero backend.
 */
export const refundsDueQuery = (q: RefundsDueFilter) =>
  queryOptions({
    queryKey: ['admin', 'refunds-due', q],
    queryFn: () => unwrap(adminRefundsDueControllerList({ query: q })),
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
    retry: false,
  });

/**
 * Health-data access journal (#63, #606): ids only, names are looked up with
 * {@link userNameQuery}. Same rule as moderation: no refetch on focus or
 * reconnect, no retry (scale-to-zero backend).
 */
export const healthAccessLogQuery = (q: HealthAccessFilter) =>
  queryOptions({
    queryKey: ['admin', 'health-access-log', q],
    queryFn: () => unwrap(healthDataAccessLogControllerList({ query: q })),
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
    retry: false,
  });

/**
 * A user record read only for its name (journal rows carry ids): shares the
 * cache of the record page, kept 5 minutes, never refetched on its own.
 */
export const userNameQuery = (id: string) =>
  queryOptions({
    ...userQuery(id),
    staleTime: 5 * 60_000,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
    retry: false,
  });

/**
 * Competitions (#690), from the public list (sorted by date, no search on the
 * API side). Same rule as moderation: no refetch on focus or reconnect, no
 * retry (scale-to-zero backend).
 */
export const competitionsQuery = (
  q: Pick<
    NonNullable<CompetitionsControllerFindAllData['query']>,
    'skip' | 'take' | 'period' | 'excludeLive' | 'search'
  >,
) =>
  queryOptions({
    queryKey: ['admin', 'competitions', 'list', q],
    queryFn: async () => {
      const page = await unwrap(competitionsControllerFindAll({ query: q }));
      const rows = (page.data ?? []).map(toCompetitionSummary);
      return { rows, total: page.meta?.total ?? rows.length };
    },
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
    retry: false,
  });

export const competitionQuery = (id: string) =>
  queryOptions({
    queryKey: ['admin', 'competitions', 'item', id],
    queryFn: async () => {
      return toCompetitionSummary(await unwrap(competitionsControllerFindOne({ path: { id } })));
    },
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
    retry: false,
  });

/**
 * Whether the results of a page of competitions are imported (#846): one
 * request per page, keyed by the ids shown, never per competition.
 */
export const competitionsResultsStatusQuery = (ids: string[]) =>
  queryOptions({
    queryKey: ['admin', 'competitions', 'results-status', ids],
    queryFn: async () => {
      const rows = await unwrap(adminCompetitionsControllerResultsStatusList({ query: { ids } }));
      return new Map(rows.map((row) => [row.competitionId, row]));
    },
    enabled: ids.length > 0,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
    retry: false,
  });

/**
 * After an import or a deletion of results: the programme (locks, counts per
 * event) and the import status of the competitions list are stale.
 */
export function invalidateCompetitionResults(qc: QueryClient, competitionId: string) {
  void qc.invalidateQueries({ queryKey: competitionProgramQuery(competitionId).queryKey });
  void qc.invalidateQueries({ queryKey: ['admin', 'competitions', 'results-status'] });
}

/** Events of a competition (ids and names for the results CSV). */
export const competitionProgramQuery = (id: string) =>
  queryOptions({
    queryKey: ['admin', 'competitions', 'program', id],
    queryFn: () => unwrap(competitionsControllerGetProgram({ path: { id } })),
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
    retry: false,
  });
