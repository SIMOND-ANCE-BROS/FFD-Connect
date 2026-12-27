import { Alert, Card, Stack, Text, Title } from '@mantine/core';
import { useQuery } from '@tanstack/react-query';
import { auditQuery } from '../api/queries';
import { ACTION_LABELS } from '../lib/auditLabels';
import { formatParisDateTime } from '../lib/parisDate';
import { ChangeSummary } from './ChangeSummary';

/** Latest back-office changes made to a record, from the audit log. */
export function AdminHistory({ targetType, id }: { targetType: 'USER' | 'CLUB'; id: string }) {
  const history = useQuery(auditQuery({ targetType, targetId: id, skip: 0, take: 20 }));
  return (
    <Stack gap="xs">
      <Title order={2} size="h4">
        Modifications faites dans le back-office
      </Title>
      {history.isError ? (
        <Alert color="red">Impossible de charger l'historique.</Alert>
      ) : !history.data ? (
        <Text size="sm" c="dimmed">
          Chargement…
        </Text>
      ) : history.data.data.length ? (
        history.data.data.map((h) => (
          <Card key={h.id} withBorder p="xs">
            <Text size="sm" fw={500}>
              {formatParisDateTime(h.createdAt)} — {ACTION_LABELS[h.action] ?? h.action} par{' '}
              {h.actorName ?? 'admin supprimé'}
            </Text>
            {h.after && <ChangeSummary before={h.before ?? {}} after={h.after} />}
          </Card>
        ))
      ) : (
        <Text size="sm" c="dimmed">
          Aucune modification admin.
        </Text>
      )}
    </Stack>
  );
}
