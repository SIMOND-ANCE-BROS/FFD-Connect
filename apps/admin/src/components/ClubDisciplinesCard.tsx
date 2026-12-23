import { Alert, Button, Card, Group, MultiSelect, Stack, Text, Title } from '@mantine/core';
import { notifications } from '@mantine/notifications';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { adminClubDisciplinesControllerSetClubDisciplines } from '../api/generated/sdk.gen';
import { clubDisciplinesQuery, disciplineCatalogQuery, unwrap } from '../api/queries';
import { apiErrorMessage } from '../lib/apiError';

/** Disciplines offered by a club (ADR-0026, #1025). */
export function ClubDisciplinesCard({ clubId }: { clubId: string }) {
  const qc = useQueryClient();
  const current = useQuery(clubDisciplinesQuery(clubId));
  const catalog = useQuery(disciplineCatalogQuery);
  // null = untouched: the select follows the server's list.
  const [draft, setDraft] = useState<string[] | null>(null);

  const save = useMutation({
    mutationFn: (disciplineCodes: string[]) =>
      unwrap(
        adminClubDisciplinesControllerSetClubDisciplines({
          path: { id: clubId },
          body: { disciplineCodes },
        }),
      ),
    onSuccess: (updated) => {
      qc.setQueryData(clubDisciplinesQuery(clubId).queryKey, updated);
      void qc.invalidateQueries({ queryKey: ['admin', 'audit'] });
      setDraft(null);
      notifications.show({ color: 'green', message: 'Disciplines mises à jour' });
    },
  });

  if (current.isError || catalog.isError) {
    return <Alert color="red">Impossible de charger les disciplines du club.</Alert>;
  }
  if (!current.data || !catalog.data) return null;

  const saved = current.data.disciplines;
  const value = draft ?? saved.map((d) => d.code);
  const groups = catalog.data.domains
    .map((domain) => {
      const items = domain.disciplines
        .filter((d) => d.active)
        .map((d) => ({ value: d.code, label: d.label }));
      // A discipline withdrawn from the catalogue stays visible on the clubs that have it.
      const withdrawn = saved.filter(
        (d) => d.domainCode === domain.code && !items.some((i) => i.value === d.code),
      );
      return {
        group: domain.label,
        items: [...items, ...withdrawn.map((d) => ({ value: d.code, label: d.label }))],
      };
    })
    .filter((g) => g.items.length > 0);

  return (
    <Card withBorder>
      <Stack gap="xs">
        <Title order={2} size="h4">
          Disciplines
        </Title>
        {!current.data.declared && (
          <Text size="sm" c="dimmed">
            Ce club n'a encore rien choisi : la danse sportive est appliquée par défaut.
          </Text>
        )}
        <MultiSelect
          label="Disciplines proposées par le club"
          data={groups}
          value={value}
          onChange={setDraft}
          searchable
          error={value.length === 0 ? 'Choisissez au moins une discipline' : undefined}
        />
        {save.isError && (
          <Alert color="red">{apiErrorMessage(save.error, "Échec de l'enregistrement")}</Alert>
        )}
        <Group>
          <Button
            // Saving the default list as is declares it.
            disabled={value.length === 0 || (draft === null && current.data.declared)}
            loading={save.isPending}
            onClick={() => save.mutate(value)}
          >
            Enregistrer les disciplines
          </Button>
        </Group>
      </Stack>
    </Card>
  );
}
