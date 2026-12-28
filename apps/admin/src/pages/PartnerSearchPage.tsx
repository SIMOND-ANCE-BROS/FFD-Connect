import {
  Alert,
  Anchor,
  Badge,
  Pagination,
  SegmentedControl,
  SimpleGrid,
  Stack,
  Text,
} from '@mantine/core';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Link, useLocation } from 'react-router';
import type { AdminPartnerReportDto, PartnerSearchReportStatus } from '../api/generated/types.gen';
import { partnerPhotosQuery, partnerReportsQuery } from '../api/queries';
import { DataTable, type DataTableColumn } from '../components/DataTable';
import { EmptyState, ListSkeleton } from '../components/ListStates';
import { PageHeader } from '../components/PageHeader';
import { PartnerPhotoCard } from '../components/PartnerPhotoCard';
import { RecordCard, RecordLine } from '../components/RecordCard';
import { apiErrorMessage } from '../lib/apiError';
import { formatParisDateTime } from '../lib/parisDate';
import {
  PARTNER_TABS,
  type PartnerTab,
  readPartnerParams,
  REPORT_REASON_LABELS,
  TAB_STATUS,
  writePartnerParams,
} from '../lib/partnerSearch';
import { useIsMobile } from '../lib/useIsMobile';
import { useListParams } from '../lib/useListParams';

const PHOTOS_PAGE = 12;
const REPORTS_PAGE = 50;

interface PageProps {
  page: number;
  onPage: (page: number) => void;
}

/** Moderation of the partner search (#8): photos before they show, then reports. */
export function PartnerSearchPage() {
  const [state, update] = useListParams(readPartnerParams, writePartnerParams);
  const isMobile = useIsMobile();
  const paging = { page: state.page, onPage: (page: number) => update({ page }) };

  return (
    <Stack>
      <PageHeader
        title="Recherche de partenaire"
        description="Une photo n’est visible qu’après votre accord. Les signalements viennent des danseurs."
      />
      <SegmentedControl
        w={{ base: '100%', sm: 'fit-content' }}
        orientation={isMobile ? 'vertical' : 'horizontal'}
        data={PARTNER_TABS}
        value={state.tab}
        onChange={(v) => update({ tab: v as PartnerTab })}
      />
      {state.tab === 'photos' ? (
        <Photos {...paging} />
      ) : (
        <Reports status={TAB_STATUS[state.tab]} {...paging} />
      )}
    </Stack>
  );
}

function Pages({ total, size, page, onPage }: PageProps & { total: number; size: number }) {
  if (total <= size) return null;
  return <Pagination total={Math.ceil(total / size)} value={page} onChange={onPage} />;
}

function Photos({ page, onPage }: PageProps) {
  const list = useQuery({
    ...partnerPhotosQuery({ skip: (page - 1) * PHOTOS_PAGE, take: PHOTOS_PAGE }),
    placeholderData: keepPreviousData,
  });
  if (list.isError) {
    return (
      <Alert color="red">{apiErrorMessage(list.error, 'Impossible de charger les photos.')}</Alert>
    );
  }
  if (!list.data) return <ListSkeleton />;
  const { data, meta } = list.data;
  return (
    <>
      <Text size="sm">
        À accepter : une personne seule, reconnaissable, sans enfant ni autre personne, en tenue de
        danse ou de ville.
      </Text>
      {data.length === 0 ? (
        <EmptyState title="Aucune photo à vérifier">
          Les nouvelles photos apparaîtront ici, la plus ancienne en premier.
        </EmptyState>
      ) : (
        <SimpleGrid cols={{ base: 1, sm: 2, lg: 3 }}>
          {data.map((photo) => (
            <PartnerPhotoCard key={photo.id} photo={photo} />
          ))}
        </SimpleGrid>
      )}
      <Pages total={meta.total} size={PHOTOS_PAGE} page={page} onPage={onPage} />
    </>
  );
}

const reportedName = (r: AdminPartnerReportDto) => `${r.reported.firstName} ${r.reported.lastName}`;

function Reports({ status, page, onPage }: PageProps & { status: PartnerSearchReportStatus }) {
  const { search } = useLocation();
  const list = useQuery({
    ...partnerReportsQuery({ status, skip: (page - 1) * REPORTS_PAGE, take: REPORTS_PAGE }),
    placeholderData: keepPreviousData,
  });
  const total = list.data?.meta.total ?? 0;
  const open = status === 'OPEN';
  const detailPath = (r: AdminPartnerReportDto) => `/partner-search/reports/${r.id}${search}`;
  const columns: DataTableColumn<AdminPartnerReportDto>[] = [
    {
      key: 'reported',
      minWidth: 170,
      weight: 1.5,
      label: 'Personne signalée',
      required: true,
      cell: (r) => (
        <Anchor component={Link} to={`/users/${r.reported.id}`} size="sm">
          {reportedName(r)}
        </Anchor>
      ),
    },
    {
      key: 'reason',
      minWidth: 160,
      priority: 1,
      label: 'Motif',
      cell: (r) => REPORT_REASON_LABELS[r.reason],
    },
    {
      key: 'createdAt',
      minWidth: 150,
      priority: 2,
      label: 'Signalée le',
      cell: (r) => formatParisDateTime(r.createdAt),
    },
    {
      key: 'open',
      minWidth: 80,
      weight: 0.4,
      label: '',
      required: true,
      cell: (r) => (
        <Anchor component={Link} to={detailPath(r)} size="sm">
          {open ? 'Traiter' : 'Voir'}
        </Anchor>
      ),
    },
  ];
  return (
    <>
      <DataTable
        tableId="partner-reports"
        columns={columns}
        rows={list.data?.data ?? []}
        rowKey={(r) => r.id}
        rowHref={detailPath}
        sort={null}
        onSortChange={() => undefined}
        loading={list.isPending}
        error={
          list.isError && apiErrorMessage(list.error, 'Impossible de charger les signalements.')
        }
        summary={
          <Text size="sm" c="dimmed">
            {total} signalement{total > 1 ? 's' : ''}
          </Text>
        }
        empty={
          <EmptyState title="Aucun signalement">Aucun signalement dans cette catégorie.</EmptyState>
        }
        renderCard={(r) => (
          <RecordCard
            to={detailPath(r)}
            title={reportedName(r)}
            badges={<Badge variant="light">{open ? 'À traiter' : 'Voir la décision'}</Badge>}
          >
            <RecordLine label="Motif">{REPORT_REASON_LABELS[r.reason]}</RecordLine>
            <RecordLine label="Signalée le">{formatParisDateTime(r.createdAt)}</RecordLine>
          </RecordCard>
        )}
      />
      {!list.isError && <Pages total={total} size={REPORTS_PAGE} page={page} onPage={onPage} />}
    </>
  );
}
