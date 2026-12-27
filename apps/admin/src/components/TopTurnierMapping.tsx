import { Badge, Stack, Table, Text } from '@mantine/core';
import {
  mappingSummary,
  STATUS_BADGES,
  type TopTurnierEventMapping,
} from '../lib/topturnierImport';

/** Which programme event each event of a TopTurnier export goes to (#786). */
export function MappingTable({ events }: { events: readonly TopTurnierEventMapping[] }) {
  if (events.length === 0) return null;
  return (
    <Stack gap={4}>
      <Text size="sm">{mappingSummary(events)}</Text>
      <Table.ScrollContainer minWidth={640}>
        <Table withTableBorder aria-label="Correspondance des épreuves">
          <Table.Thead>
            <Table.Tr>
              <Table.Th>Épreuve TopTurnier</Table.Th>
              <Table.Th>État</Table.Th>
              <Table.Th>Épreuve du programme</Table.Th>
              <Table.Th ta="right">Lignes</Table.Th>
              <Table.Th>Remarque</Table.Th>
            </Table.Tr>
          </Table.Thead>
          <Table.Tbody>
            {events.map((e) => (
              <Table.Tr key={e.folder}>
                <Table.Td>{e.label}</Table.Td>
                <Table.Td>
                  <Badge color={STATUS_BADGES[e.status].color} variant="light" miw="max-content">
                    {STATUS_BADGES[e.status].label}
                  </Badge>
                </Table.Td>
                <Table.Td>{e.eventName ?? '—'}</Table.Td>
                <Table.Td ta="right">{e.rows}</Table.Td>
                <Table.Td>
                  {[
                    e.added ? 'open regroupé absent du programme : ajouté par l’import' : null,
                    e.exact === false ? 'classes d’âge réunies : vérifier l’épreuve' : null,
                    e.message,
                  ]
                    .filter(Boolean)
                    .join(' ; ') || '—'}
                </Table.Td>
              </Table.Tr>
            ))}
          </Table.Tbody>
        </Table>
      </Table.ScrollContainer>
    </Stack>
  );
}
