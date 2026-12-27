import { Alert, MultiSelect, Stack, Text } from '@mantine/core';
import { notifications } from '@mantine/notifications';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { adminClubDisciplinesControllerSetClubDisciplines } from '../api/generated/sdk.gen';
import type { ClubDisciplinesDto, AdminDisciplineCatalogDto } from '../api/generated/types.gen';
import { clubDisciplinesQuery, disciplineCatalogQuery, unwrap } from '../api/queries';
import { apiErrorMessage } from '../lib/apiError';
import { BlockFormActions, RecordBlock } from './RecordBlock';

/** Disciplines offered by a club (ADR-0026, #1025). */
export function ClubDisciplinesCard({ clubId }: { clubId: string }) {
  const current = useQuery(clubDisciplinesQuery(clubId));
  const catalog = useQuery(disciplineCatalogQuery);

  const offered = current.data;
  const choices = catalog.data;
  if (!offered || !choices) {
    return current.isError || catalog.isError ? (
      <Alert color="red">Impossible de charger les disciplines du club.</Alert>
    ) : null;
  }

  return (
    <RecordBlock
      title="Disciplines"
      form={(close) => (
        <DisciplinesForm clubId={clubId} offered={offered} catalog={choices} onDone={close} />
      )}
    >
      <Stack gap="xs">
        {!offered.declared && (
          <Text size="sm" c="dimmed">
            Ce club n'a encore rien choisi : la danse sportive est appliquée par défaut.
          </Text>
        )}
        {offered.disciplines.length > 0 && (
          <Text fw={500}>{offered.disciplines.map((d) => d.label).join(', ')}</Text>
        )}
      </Stack>
    </RecordBlock>
  );
}

function DisciplinesForm({
  clubId,
  offered,
  catalog,
  onDone,
}: {
  clubId: string;
  offered: ClubDisciplinesDto;
  catalog: AdminDisciplineCatalogDto;
  onDone: () => void;
}) {
  const qc = useQueryClient();
  const saved = offered.disciplines;
  const [value, setValue] = useState(() => saved.map((d) => d.code));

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
      onDone();
      notifications.show({ color: 'green', message: 'Disciplines mises à jour' });
    },
  });

  const groups = catalog.domains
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
  const unchanged = value.length === saved.length && saved.every((d) => value.includes(d.code));

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        save.mutate(value);
      }}
    >
      <Stack gap="md">
        <MultiSelect
          label="Disciplines proposées par le club"
          // Saving the default list as is declares it.
          description={
            offered.declared
              ? undefined
              : 'Enregistrer cette liste telle quelle confirme le choix par défaut.'
          }
          data={groups}
          value={value}
          onChange={setValue}
          searchable
          error={value.length === 0 ? 'Choisissez au moins une discipline' : undefined}
        />
        {save.isError && (
          <Alert color="red">{apiErrorMessage(save.error, "Échec de l'enregistrement")}</Alert>
        )}
        <BlockFormActions
          onCancel={onDone}
          disabled={value.length === 0 || (unchanged && offered.declared)}
          loading={save.isPending}
        />
      </Stack>
    </form>
  );
}
