import { Alert, Anchor, Button, Card, Grid, Group, Stack, Text, Title } from '@mantine/core';
import { useQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { Link, useSearchParams } from 'react-router';
import {
  auditQuery,
  competitionsQuery,
  competitionsResultsStatusQuery,
  licenseClaimsQuery,
  licenseRenewalsQuery,
  moderationListQuery,
  partnerPhotosQuery,
  partnerReportsQuery,
  refundsDueQuery,
  statsQuery,
} from '../api/queries';
import { EmptyState, ListSkeleton } from '../components/ListStates';
import { PageHeader } from '../components/PageHeader';
import { UNAVAILABLE_MESSAGE } from '../lib/apiError';
import { ACTION_LABELS, VIEW_ACTIONS } from '../lib/auditLabels';
import { competitionDates, isHeld, resultsStatusDetail } from '../lib/competitions';
import { filtersQuery } from '../lib/listFilters';
import { formatParisDateTime } from '../lib/parisDate';
import {
  claimRequest,
  correctionRequest,
  isRequestKind,
  oldestFirst,
  oldestSentence,
  type PendingRequest,
  photoRequest,
  queueTitle,
  renewalRequest,
  reportRequest,
  REQUEST_KIND_LIST,
  REQUEST_KINDS,
  type RequestKind,
  waitingSince,
} from '../lib/requestQueue';

/** Oldest requests read per queue: past it, the queue's own page takes over. */
const QUEUE_SIZE = 20;
const RECENT_CHANGES = 5;
/** Consultations stay in the journal: they would push the real changes out of the list. */
const CHANGES_ONLY = filtersQuery([{ field: 'action', op: 'notIn', value: [...VIEW_ACTIONS] }]);
/** Latest finished competitions checked for missing results. */
const FINISHED_CHECKED = 10;
/** Of those, how many are named one by one. */
const MISSING_NAMED = 3;

function Section({
  title,
  action,
  children,
}: {
  title: string;
  action?: ReactNode;
  children: ReactNode;
}) {
  return (
    <Stack component="section" gap="xs" aria-label={title}>
      <Group justify="space-between" wrap="wrap">
        <Title order={2} size="h4">
          {title}
        </Title>
        {action}
      </Group>
      {children}
    </Stack>
  );
}

interface Queue {
  requests: PendingRequest[];
  total: number;
  isPending: boolean;
  /** Nothing to show: the read failed, or is being tried again after a failure. */
  isError: boolean;
  isFetching: boolean;
  refetch: () => unknown;
}

/** The queues, read once on open and never polled (scale-to-zero backend). */
function useQueues(): Record<RequestKind, Queue> {
  const query = { status: 'PENDING', skip: 0, take: QUEUE_SIZE } as const;
  const renewals = useQuery(licenseRenewalsQuery(query));
  const claims = useQuery(licenseClaimsQuery(query));
  const corrections = useQuery(moderationListQuery(query));
  const photos = useQuery(partnerPhotosQuery({ skip: 0, take: QUEUE_SIZE }));
  const reports = useQuery(partnerReportsQuery({ status: 'OPEN', skip: 0, take: QUEUE_SIZE }));
  const queue = (
    q: Pick<Queue, 'isPending' | 'isError' | 'isFetching' | 'refetch'> & {
      errorUpdateCount: number;
    },
    requests: PendingRequest[] = [],
    total = 0,
  ): Queue => {
    // Retrying a query without data puts it back to « pending »: it stays a
    // failed queue until it answers, so the alert and its button do not vanish.
    const isError = q.isError || (q.isPending && q.errorUpdateCount > 0);
    return {
      // A failed refresh keeps the previous rows in cache: they may be decided already.
      requests: isError ? [] : requests,
      total: isError ? 0 : total,
      isPending: q.isPending && !isError,
      isError,
      isFetching: q.isFetching,
      refetch: q.refetch,
    };
  };
  return {
    renewals: queue(renewals, renewals.data?.data.map(renewalRequest), renewals.data?.meta.total),
    claims: queue(claims, claims.data?.data.map(claimRequest), claims.data?.meta.total),
    corrections: queue(
      corrections,
      corrections.data?.data.map(correctionRequest),
      corrections.data?.meta.total,
    ),
    photos: queue(photos, photos.data?.data.map(photoRequest), photos.data?.meta.total),
    reports: queue(reports, reports.data?.data.map(reportRequest), reports.data?.meta.total),
  };
}

function RequestLine({ request }: { request: PendingRequest }) {
  return (
    <li>
      <Link to={request.to} className="app-request">
        <span className="app-request-text">
          <Text component="span" display="block" fw={700}>
            {request.title}
          </Text>
          <Text component="span" display="block" size="sm">
            {REQUEST_KINDS[request.kind].one}
          </Text>
          <Text component="span" display="block" size="sm" c="dimmed">
            {request.detail}
          </Text>
        </span>
        <Text component="span" size="sm" c="dimmed" className="app-tabular">
          {waitingSince(request.since)}
        </Text>
        <span className="app-request-action">Traiter</span>
      </Link>
    </li>
  );
}

function RequestList({
  queues,
  kind,
  onKindChange,
}: {
  queues: Record<RequestKind, Queue>;
  kind: RequestKind | null;
  onKindChange: (kind: RequestKind | null) => void;
}) {
  const shown = kind ? [kind] : REQUEST_KIND_LIST;
  const failed = shown.filter((k) => queues[k].isError);
  const cut = shown.filter((k) => queues[k].total > queues[k].requests.length);
  const requests = oldestFirst(shown.flatMap((k) => queues[k].requests));
  const total = REQUEST_KIND_LIST.reduce((sum, k) => sum + queues[k].total, 0);
  const waiting = shown.filter((k) => queues[k].isPending);
  const known = REQUEST_KIND_LIST.every((k) => !queues[k].isPending && !queues[k].isError);

  const filter = (value: RequestKind | null, label: string, queue?: Queue) => (
    <Button
      key={label}
      size="xs"
      radius="xl"
      variant={kind === value ? 'filled' : 'default'}
      aria-pressed={kind === value}
      onClick={() => onKindChange(value)}
    >
      {label}
      {queue
        ? queue.isPending || queue.isError
          ? ''
          : ` (${queue.total})`
        : known
          ? ` (${total})`
          : ''}
    </Button>
  );

  return (
    <Stack component="section" gap="sm" aria-label="Demandes">
      <Group gap="xs" role="group" aria-label="Filtrer les demandes">
        {filter(null, 'Tout')}
        {REQUEST_KIND_LIST.map((k) => filter(k, REQUEST_KINDS[k].filter, queues[k]))}
      </Group>
      {failed.length > 0 && (
        <Alert color="red" title="Certaines demandes n’ont pas pu être chargées">
          <Text size="sm">
            {`Il manque : ${failed.map((k) => REQUEST_KINDS[k].filter.toLowerCase()).join(', ')}.`}
          </Text>
          <Button
            size="xs"
            mt="xs"
            variant="default"
            loading={failed.some((k) => queues[k].isFetching)}
            onClick={() => failed.forEach((k) => void queues[k].refetch())}
          >
            Réessayer
          </Button>
        </Alert>
      )}
      {waiting.length > 0 && requests.length === 0 ? (
        <ListSkeleton />
      ) : (
        <>
          {waiting.length > 0 && (
            <Text size="sm" c="dimmed" role="status">
              {`Chargement en cours : ${waiting.map((k) => REQUEST_KINDS[k].filter.toLowerCase()).join(', ')}…`}
            </Text>
          )}
          {requests.length > 0 && (
            <Card withBorder padding={0}>
              <Stack gap={0} component="ul" m={0} p={0} style={{ listStyle: 'none' }}>
                {requests.map((r) => (
                  <RequestLine key={`${r.kind}-${r.id}`} request={r} />
                ))}
              </Stack>
            </Card>
          )}
          {requests.length === 0 && failed.length === 0 && (
            <EmptyState title={kind ? 'Aucune demande de ce type' : 'Tout est traité'}>
              Les nouvelles demandes apparaîtront ici, la plus ancienne en premier.
            </EmptyState>
          )}
          {cut.map((k) => (
            <Text key={k} size="sm" c="dimmed">
              {`${REQUEST_KINDS[k].filter} : seules les ${queues[k].requests.length} plus anciennes demandes sont affichées ici. `}
              <Anchor component={Link} to={REQUEST_KINDS[k].listPath} size="sm">
                {`Voir les ${queues[k].total}`}
              </Anchor>
            </Text>
          ))}
        </>
      )}
    </Stack>
  );
}

/** Finished competitions whose results are missing, refunds owed, licences about to expire. */
function Watchlist() {
  const finished = useQuery(competitionsQuery({ skip: 0, take: FINISHED_CHECKED, period: 'PAST' }));
  const rows = (finished.data?.rows ?? []).filter((c) => isHeld(c));
  const results = useQuery(competitionsResultsStatusQuery(rows.map((c) => c.id)));
  const refunds = useQuery(refundsDueQuery({ skip: 0, take: 1 }));
  const stats = useQuery(statsQuery('12w'));

  const queries = [finished, refunds, stats, ...(rows.length > 0 ? [results] : [])];
  const loading = queries.some((q) => q.isPending);
  const failed = queries.some((q) => q.isError);

  const missing = rows.flatMap((c) => {
    const status = results.data?.get(c.id);
    return status && status.eventCount > 0 && status.resultsStatus !== 'COMPLETE'
      ? [{ ...c, detail: resultsStatusDetail(status) }]
      : [];
  });
  const refundCount = refunds.data?.meta.total ?? 0;
  const expiring = stats.data?.licences.expiring30d ?? 0;

  const lines: { key: string; to: string; label: string; detail: string }[] = [
    ...missing.slice(0, MISSING_NAMED).map((c) => ({
      key: c.id,
      to: `/competitions/${c.id}`,
      label: `Résultats à compléter : ${c.title}`,
      detail: `${competitionDates(c)}, ${c.detail.toLowerCase()}`,
    })),
    ...(missing.length > MISSING_NAMED
      ? [
          {
            key: 'more-results',
            to: '/competitions?period=PAST',
            label: 'Voir les compétitions',
            detail: `Résultats à compléter aussi pour ${missing.length - MISSING_NAMED} autre${missing.length > MISSING_NAMED + 1 ? 's' : ''}`,
          },
        ]
      : []),
    ...(refundCount > 0
      ? [
          {
            key: 'refunds',
            to: '/refunds-due',
            label: refundCount > 1 ? `${refundCount} remboursements dus` : '1 remboursement dû',
            detail: 'Paiements à rembourser par les clubs organisateurs',
          },
        ]
      : []),
    ...(expiring > 0
      ? [
          {
            key: 'expiring',
            to: '/stats',
            label: `${expiring} licence${expiring > 1 ? 's' : ''} expire${expiring > 1 ? 'nt' : ''} sous 30 jours`,
            detail: 'Voir les statistiques',
          },
        ]
      : []),
  ];

  return (
    <Section title="À surveiller">
      {loading ? (
        <ListSkeleton rows={3} />
      ) : (
        <Stack gap="sm">
          {lines.map((line) => (
            <div key={line.key}>
              <Anchor component={Link} to={line.to} size="sm" fw={500}>
                {line.label}
              </Anchor>
              <Text size="sm" c="dimmed">
                {line.detail}
              </Text>
            </div>
          ))}
          {failed && (
            <Alert color="red">Une partie de ces informations n’a pas pu être chargée.</Alert>
          )}
          {!failed && lines.length === 0 && (
            <Text size="sm" c="dimmed">
              Rien à signaler.
            </Text>
          )}
        </Stack>
      )}
    </Section>
  );
}

function RecentChanges() {
  const log = useQuery(auditQuery({ ...CHANGES_ONLY, skip: 0, take: RECENT_CHANGES }));
  return (
    <Section
      title="Derniers changements"
      action={
        <Anchor component={Link} to="/audit-log" size="sm">
          Voir le journal
        </Anchor>
      }
    >
      {log.isError ? (
        <Alert color="red">{UNAVAILABLE_MESSAGE}</Alert>
      ) : !log.data ? (
        <ListSkeleton rows={RECENT_CHANGES} />
      ) : log.data.data.length === 0 ? (
        <Text size="sm" c="dimmed">
          Aucune action enregistrée
        </Text>
      ) : (
        <Stack gap="xs" component="ul" m={0} p={0} style={{ listStyle: 'none' }}>
          {log.data.data.map((entry) => (
            <li key={entry.id}>
              <Text size="sm" fw={500}>
                {ACTION_LABELS[entry.action]}
              </Text>
              <Text size="sm" c="dimmed" className="app-tabular">
                {`${entry.actorName ?? 'Système'}, ${formatParisDateTime(entry.createdAt)}`}
              </Text>
            </li>
          ))}
        </Stack>
      )}
    </Section>
  );
}

/**
 * Home of the back-office (#1418): every request waiting for a decision in one
 * list, the oldest first, then what to keep an eye on. No document is read
 * here: opening a health document stays a deliberate, logged action.
 */
export function DashboardPage() {
  const [params, setParams] = useSearchParams();
  const type = params.get('type');
  const kind = isRequestKind(type) ? type : null;
  const queues = useQueues();
  const all = REQUEST_KIND_LIST.map((k) => queues[k]);
  // No total while a queue is loading or missing: it would be wrong.
  const known = all.every((q) => !q.isPending && !q.isError);
  const oldest = oldestFirst(all.flatMap((q) => q.requests)).find((r) => r.since);
  return (
    <Stack gap="lg">
      <PageHeader
        title={known ? queueTitle(all.reduce((sum, q) => sum + q.total, 0)) : 'À traiter'}
        description={known && oldest ? oldestSentence(oldest.since) : undefined}
      />
      <Grid gutter={{ base: 'lg', lg: 'xl' }}>
        <Grid.Col span={{ base: 12, lg: 8 }}>
          <RequestList
            queues={queues}
            kind={kind}
            onKindChange={(next) => setParams(next ? { type: next } : {}, { replace: true })}
          />
        </Grid.Col>
        <Grid.Col span={{ base: 12, lg: 4 }}>
          <Stack gap="xl">
            <Watchlist />
            <RecentChanges />
          </Stack>
        </Grid.Col>
      </Grid>
    </Stack>
  );
}
