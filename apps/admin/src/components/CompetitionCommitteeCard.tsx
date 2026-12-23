import { Alert, Card, Select, Stack, Title } from '@mantine/core';
import { notifications } from '@mantine/notifications';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { adminCommitteesControllerSetCompetitionCommittee } from '../api/generated/sdk.gen';
import { committeesQuery, competitionCommitteeQuery, unwrap } from '../api/queries';
import { apiErrorMessage } from '../lib/apiError';

/** Committee that organises the competition (#649); saved as soon as it is picked. */
export function CompetitionCommitteeCard({ competitionId }: { competitionId: string }) {
  const qc = useQueryClient();
  const current = useQuery(competitionCommitteeQuery(competitionId));
  const list = useQuery(committeesQuery);

  const save = useMutation({
    mutationFn: (committeeId: string | null) =>
      unwrap(
        adminCommitteesControllerSetCompetitionCommittee({
          path: { competitionId },
          body: { committeeId },
        }),
      ),
    onSuccess: (updated) => {
      qc.setQueryData(competitionCommitteeQuery(competitionId).queryKey, updated);
      void qc.invalidateQueries({ queryKey: committeesQuery.queryKey });
      void qc.invalidateQueries({ queryKey: ['admin', 'audit'] });
      notifications.show({ color: 'green', message: 'Comité organisateur mis à jour' });
    },
  });

  if (current.isError || list.isError) {
    return <Alert color="red">Impossible de charger le comité organisateur.</Alert>;
  }
  if (!current.data || !list.data) return null;

  return (
    <Card withBorder>
      <Stack gap="xs">
        <Title order={2} size="h4">
          Comité organisateur
        </Title>
        <Select
          label="Comité"
          description="Pour information : ce choix ne donne aucun droit sur la compétition."
          placeholder="Aucun"
          clearable
          searchable
          maw={{ sm: 480 }}
          nothingFoundMessage="Aucun comité"
          disabled={save.isPending}
          value={save.isPending ? save.variables : current.data.committeeId}
          onChange={(id) => save.mutate(id)}
          data={list.data.committees.map((c) => ({ value: c.id, label: c.name }))}
          error={save.isError && apiErrorMessage(save.error, "Échec de l'enregistrement")}
        />
      </Stack>
    </Card>
  );
}
