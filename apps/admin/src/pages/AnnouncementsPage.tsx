import { Pagination, Paper, Stack, Text } from '@mantine/core';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import type { AnnouncementDto } from '../api/generated/types.gen';
import { announcementsQuery } from '../api/queries';
import { AnnouncementForm } from '../components/AnnouncementForm';
import { DataTable, type DataTableColumn } from '../components/DataTable';
import { EmptyState } from '../components/ListStates';
import { PageHeader } from '../components/PageHeader';
import { RecordLine } from '../components/RecordCard';
import { apiErrorMessage } from '../lib/apiError';
import { formatParisDateTime } from '../lib/parisDate';

const PAGE_SIZE = 20;

const target = (a: AnnouncementDto) =>
  [a.disciplineLabel, a.committeeName, a.clubName].filter(Boolean).join(' · ') ||
  'Tous les comptes';
const sender = (a: AnnouncementDto) => a.sentByName ?? 'Compte supprimé';
const pushed = (a: AnnouncementDto) => (a.pushCount === null ? '—' : String(a.pushCount));

function Message({ announcement: a }: { announcement: AnnouncementDto }) {
  return (
    <>
      <Text size="sm" fw={600}>
        {a.title}
      </Text>
      <Text size="sm" style={{ whiteSpace: 'pre-wrap' }}>
        {a.body}
      </Text>
      {a.competitionTitle && (
        <Text size="xs" c="dimmed">
          Ouvre : {a.competitionTitle}
        </Text>
      )}
    </>
  );
}

const COLUMNS: DataTableColumn<AnnouncementDto>[] = [
  {
    key: 'createdAt',
    label: 'Envoyée le',
    minWidth: 150,
    required: true,
    cell: (a) => formatParisDateTime(a.createdAt),
  },
  {
    key: 'message',
    label: 'Annonce',
    minWidth: 260,
    weight: 3,
    wrap: true,
    required: true,
    cell: (a) => <Message announcement={a} />,
  },
  { key: 'target', label: 'Cible', minWidth: 160, wrap: true, priority: 1, cell: target },
  {
    key: 'recipients',
    label: 'Destinataires',
    minWidth: 120,
    priority: 2,
    cell: (a) => a.recipientCount,
  },
  { key: 'pushed', label: 'Téléphones', minWidth: 110, priority: 3, cell: pushed },
  { key: 'sender', label: 'Envoyée par', minWidth: 150, priority: 4, cell: sender },
];

/** Composes an announcement and lists the past ones (#648). */
export function AnnouncementsPage() {
  const [page, setPage] = useState(1);
  const list = useQuery({
    ...announcementsQuery({ skip: (page - 1) * PAGE_SIZE, take: PAGE_SIZE }),
    placeholderData: keepPreviousData,
  });
  const total = list.data?.meta.total ?? 0;

  return (
    <Stack>
      <PageHeader
        title="Annonces"
        description="Un message reçu dans l'app et en notification sur le téléphone, par tous les comptes ou par une cible. Chacun peut couper ces notifications dans ses réglages. L'annonce reste alors lisible dans l'app."
      />
      <AnnouncementForm />
      <DataTable
        tableId="announcements"
        columns={COLUMNS}
        rows={list.data?.data ?? []}
        rowKey={(a) => a.id}
        sort={null}
        onSortChange={() => undefined}
        loading={list.isPending}
        error={list.isError && apiErrorMessage(list.error, 'Impossible de charger les annonces.')}
        summary={
          <Text size="sm" c="dimmed">
            {total > 1 ? `${total} annonces envoyées` : `${total} annonce envoyée`}
          </Text>
        }
        empty={<EmptyState title="Aucune annonce">Aucune annonce n'a été envoyée.</EmptyState>}
        renderCard={(a) => (
          <Paper withBorder p="sm">
            <Stack gap={6}>
              <Message announcement={a} />
              <RecordLine label="Envoyée le">{formatParisDateTime(a.createdAt)}</RecordLine>
              <RecordLine label="Cible">{target(a)}</RecordLine>
              <RecordLine label="Destinataires">{a.recipientCount}</RecordLine>
              <RecordLine label="Téléphones">{pushed(a)}</RecordLine>
              <RecordLine label="Envoyée par">{sender(a)}</RecordLine>
            </Stack>
          </Paper>
        )}
      />
      {total > PAGE_SIZE && (
        <Pagination total={Math.ceil(total / PAGE_SIZE)} value={page} onChange={setPage} />
      )}
    </Stack>
  );
}
