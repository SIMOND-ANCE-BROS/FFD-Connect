import { Anchor, Badge, Pagination, SegmentedControl, Stack, Text, TextInput } from '@mantine/core';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Link } from 'react-router';
import type { CompetitionResultsStatusDto } from '../api/generated/types.gen';
import { competitionsQuery, competitionsResultsStatusQuery } from '../api/queries';
import { DataTable, type DataTableColumn } from '../components/DataTable';
import { EmptyState } from '../components/ListStates';
import { PageHeader } from '../components/PageHeader';
import { RecordCard, RecordLine } from '../components/RecordCard';
import { apiErrorMessage } from '../lib/apiError';
import {
  COMPETITION_STATUS_BADGES,
  competitionDates,
  RESULTS_STATUS_BADGES,
  resultsStatusDetail,
  type CompetitionSummary,
} from '../lib/competitions';
import { useListParams } from '../lib/useListParams';
import { useUrlSearch } from '../lib/useUrlSearch';

const PAGE_SIZE = 50;

/** `ALL` is the API's own order (oldest first); the others send `period`. */
const PERIODS = [
  { value: 'UPCOMING', label: 'À venir', empty: 'Aucune compétition à venir' },
  { value: 'LIVE', label: 'En cours', empty: 'Aucune compétition en cours' },
  { value: 'PAST', label: 'Terminées', empty: 'Aucune compétition terminée' },
  { value: 'ALL', label: 'Toutes', empty: 'Aucune compétition' },
] as const;
type Period = (typeof PERIODS)[number]['value'];
const DEFAULT_PERIOD: Period = 'UPCOMING';

interface CompetitionsUrlState {
  page: number;
  period: Period;
  q: string;
}

const readParams = (params: URLSearchParams): CompetitionsUrlState => {
  const page = Number(params.get('page'));
  const period = PERIODS.find((p) => p.value === params.get('period'))?.value ?? DEFAULT_PERIOD;
  return { page: Number.isInteger(page) && page > 1 ? page : 1, period, q: params.get('q') ?? '' };
};

/** Changing the period or the search goes back to the first page. */
const writeParams = (current: URLSearchParams, patch: Partial<CompetitionsUrlState>) => {
  const { period, q } = { ...readParams(current), ...patch };
  const page = patch.page ?? 1;
  return new URLSearchParams({
    ...(period !== DEFAULT_PERIOD && { period }),
    ...(q && { q }),
    ...(page > 1 && { page: String(page) }),
  });
};

function StatusBadge({ status }: { status: string | null }) {
  if (!status) return null;
  const badge = COMPETITION_STATUS_BADGES[status] ?? { label: status, color: 'gray' };
  return (
    <Badge variant="light" color={badge.color}>
      {badge.label}
    </Badge>
  );
}

/** « Importés / Partiels / Aucun » (#846); nothing while unknown. */
function ResultsBadge({ status }: { status: CompetitionResultsStatusDto | undefined }) {
  if (!status) return null;
  const badge = RESULTS_STATUS_BADGES[status.resultsStatus];
  const detail = resultsStatusDetail(status);
  const counts =
    status.resultsStatus === 'PARTIAL' ? ` ${status.eventsWithResults}/${status.eventCount}` : '';
  return (
    <Badge variant="light" color={badge.color} title={detail}>
      {badge.label}
      {counts}
    </Badge>
  );
}

export function CompetitionsPage() {
  const [state, update] = useListParams(readParams, writeParams);
  const [search, setSearch] = useUrlSearch(state.q, (q) => update({ q }, { replace: true }));
  const list = useQuery({
    ...competitionsQuery({
      skip: (state.page - 1) * PAGE_SIZE,
      take: PAGE_SIZE,
      ...(state.period !== 'ALL' && { period: state.period }),
      ...(state.q && { search: state.q }),
    }),
    placeholderData: keepPreviousData,
  });
  const total = list.data?.total ?? 0;
  // A competition under way comes with the other periods too, for the installed
  // app versions (#1471): here it is listed under « En cours » only.
  const rows = (list.data?.rows ?? []).filter(
    (c) => state.period === 'ALL' || state.period === 'LIVE' || c.status !== 'LIVE',
  );
  const results = useQuery({
    ...competitionsResultsStatusQuery(rows.map((c) => c.id)),
    placeholderData: keepPreviousData,
  });
  const resultsOf = (c: CompetitionSummary) => results.data?.get(c.id);

  const columns: DataTableColumn<CompetitionSummary>[] = [
    {
      key: 'title',
      minWidth: 220,
      weight: 2.5,
      label: 'Compétition',
      required: true,
      cell: (c) => (
        <Anchor component={Link} to={`/competitions/${c.id}`} size="sm" fw={500}>
          {c.title}
        </Anchor>
      ),
    },
    { key: 'date', minWidth: 200, priority: 1, label: 'Dates', cell: competitionDates },
    {
      key: 'place',
      minWidth: 160,
      weight: 1.5,
      priority: 3,
      label: 'Lieu',
      cell: (c) => c.place ?? '—',
    },
    {
      key: 'status',
      minWidth: 110,
      priority: 2,
      label: 'Statut',
      cell: (c) => <StatusBadge status={c.status} />,
    },
    {
      key: 'results',
      minWidth: 110,
      priority: 2,
      label: 'Résultats',
      cell: (c) => <ResultsBadge status={resultsOf(c)} />,
    },
  ];

  return (
    <Stack>
      <PageHeader
        title="Compétitions"
        description="Compétitions synchronisées depuis la FFD ou créées par les clubs, par date."
      />
      <SegmentedControl
        aria-label="Période"
        w={{ base: '100%', sm: 'fit-content' }}
        data={PERIODS.map(({ value, label }) => ({ value, label }))}
        value={state.period}
        onChange={(period) => update({ period: period as Period })}
      />
      <DataTable
        tableId="competitions"
        columns={columns}
        rows={rows}
        rowKey={(c) => c.id}
        rowHref={(c) => `/competitions/${c.id}`}
        sort={null}
        onSortChange={() => undefined}
        toolbar={
          <TextInput
            aria-label="Rechercher une compétition"
            maxLength={100}
            placeholder="Titre ou ville"
            maw={{ sm: 360 }}
            value={search}
            onChange={(e) => setSearch(e.currentTarget.value)}
          />
        }
        loading={list.isPending}
        error={
          list.isError && apiErrorMessage(list.error, 'Impossible de charger les compétitions.')
        }
        summary={
          <Text size="sm" c="dimmed">
            {total} compétition{total > 1 ? 's' : ''}
          </Text>
        }
        empty={
          <EmptyState title={PERIODS.find((p) => p.value === state.period)!.empty}>
            {state.q && `Aucun titre ni aucune ville ne contient « ${state.q} ».`}
          </EmptyState>
        }
        renderCard={(c) => (
          <RecordCard
            to={`/competitions/${c.id}`}
            title={c.title}
            badges={<StatusBadge status={c.status} />}
          >
            <RecordLine label="Dates">{competitionDates(c)}</RecordLine>
            {c.place && <RecordLine label="Lieu">{c.place}</RecordLine>}
            {resultsOf(c) && (
              <RecordLine label="Résultats">
                <ResultsBadge status={resultsOf(c)} />
              </RecordLine>
            )}
          </RecordCard>
        )}
      />
      {!list.isError && total > PAGE_SIZE && (
        <Pagination
          total={Math.ceil(total / PAGE_SIZE)}
          value={state.page}
          onChange={(page) => update({ page })}
        />
      )}
    </Stack>
  );
}
