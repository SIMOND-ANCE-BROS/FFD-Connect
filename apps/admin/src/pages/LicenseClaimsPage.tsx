import { Anchor, Badge, Pagination, SegmentedControl, Stack, Text } from '@mantine/core';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Link, useLocation } from 'react-router';
import type { AdminLicenseClaimListItemDto } from '../api/generated/types.gen';
import { licenseClaimsQuery } from '../api/queries';
import { DataTable, type DataTableColumn } from '../components/DataTable';
import { EmptyState } from '../components/ListStates';
import { PageHeader } from '../components/PageHeader';
import { RecordCard, RecordLine } from '../components/RecordCard';
import { apiErrorMessage } from '../lib/apiError';
import {
  CLAIM_TABS,
  claimReviewer,
  type ClaimTab,
  readClaimParams,
  readingSummary,
  writeClaimParams,
} from '../lib/licenseClaims';
import { formatParisDateTime } from '../lib/parisDate';
import { useIsMobile } from '../lib/useIsMobile';
import { useListParams } from '../lib/useListParams';

const PAGE_SIZE = 50;

type Claim = AdminLicenseClaimListItemDto;

/** Queue of the licence proofs (#987): the attestation is opened on the detail only. */
export function LicenseClaimsPage() {
  const { search } = useLocation();
  const [state, update] = useListParams(readClaimParams, writeClaimParams);
  const isMobile = useIsMobile();
  const list = useQuery({
    ...licenseClaimsQuery({
      status: state.status,
      skip: (state.page - 1) * PAGE_SIZE,
      take: PAGE_SIZE,
    }),
    placeholderData: keepPreviousData,
  });
  const total = list.data?.meta.total ?? 0;
  const decided = state.status !== 'PENDING';
  const detailPath = (c: Claim) => `/license-claims/${c.id}${search}`;

  const columns: DataTableColumn<Claim>[] = [
    {
      key: 'name',
      minWidth: 170,
      weight: 1.5,
      label: 'Licencié',
      required: true,
      cell: (c) => (
        <Anchor component={Link} to={`/users/${c.user.id}`} size="sm">
          {c.user.firstName} {c.user.lastName}
        </Anchor>
      ),
    },
    {
      key: 'licenseNumber',
      minWidth: 150,
      priority: 1,
      label: 'Licence demandée',
      cell: (c) => c.licenseNumber,
    },
    {
      key: 'reading',
      minWidth: 220,
      weight: 1.5,
      priority: 3,
      label: 'Lecture automatique',
      cell: readingSummary,
    },
    {
      key: 'submittedAt',
      minWidth: 150,
      priority: 2,
      label: 'Envoyée le',
      cell: (c) => formatParisDateTime(c.submittedAt),
    },
    // A pending request has no decision yet: this column would be empty.
    ...(decided
      ? [
          {
            key: 'reviewedBy',
            minWidth: 150,
            priority: 4,
            label: 'Traitée par',
            cell: claimReviewer,
          },
        ]
      : []),
    {
      key: 'open',
      minWidth: 80,
      weight: 0.4,
      label: '',
      required: true,
      cell: (c) => (
        <Anchor component={Link} to={detailPath(c)} size="sm">
          {decided ? 'Voir' : 'Traiter'}
        </Anchor>
      ),
    },
  ];

  return (
    <Stack>
      <PageHeader
        title="Preuves de licence"
        description="Vérifier qu’une licence appartient bien à la personne qui la demande."
      />
      <SegmentedControl
        w={{ base: '100%', sm: 'fit-content' }}
        orientation={isMobile ? 'vertical' : 'horizontal'}
        data={CLAIM_TABS}
        value={state.status}
        onChange={(v) => update({ status: v as ClaimTab })}
      />
      <DataTable
        tableId="license-claims"
        columns={columns}
        rows={list.data?.data ?? []}
        rowKey={(c) => c.id}
        rowHref={detailPath}
        sort={null}
        onSortChange={() => undefined}
        loading={list.isPending}
        error={list.isError && apiErrorMessage(list.error, 'Impossible de charger les demandes.')}
        summary={
          <Text size="sm" c="dimmed">
            {total} demande{total > 1 ? 's' : ''}
          </Text>
        }
        empty={<EmptyState title="Aucune demande">Aucune preuve dans cette catégorie.</EmptyState>}
        renderCard={(c) => (
          <RecordCard
            to={detailPath(c)}
            title={`${c.user.firstName} ${c.user.lastName}`}
            badges={<Badge variant="light">{decided ? 'Voir la décision' : 'À traiter'}</Badge>}
          >
            <RecordLine label="Licence demandée">{c.licenseNumber}</RecordLine>
            <RecordLine label="Lecture automatique">{readingSummary(c)}</RecordLine>
            <RecordLine label="Envoyée le">{formatParisDateTime(c.submittedAt)}</RecordLine>
            {decided && <RecordLine label="Traitée par">{claimReviewer(c)}</RecordLine>}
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
