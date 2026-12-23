import {
  Alert,
  Button,
  Card,
  Divider,
  Group,
  Modal,
  MultiSelect,
  Select,
  Stack,
  Text,
  TextInput,
  Title,
} from '@mantine/core';
import { useForm } from '@mantine/form';
import { notifications } from '@mantine/notifications';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import {
  adminCommitteesControllerCreate,
  adminCommitteesControllerDelete,
  adminCommitteesControllerSetClubs,
  adminCommitteesControllerUpdate,
} from '../api/generated/sdk.gen';
import type {
  AdminCommitteeClubDto,
  AdminCommitteeDto,
  AdminCommitteesDto,
} from '../api/generated/types.gen';
import { committeeClubsQuery, committeesQuery, unwrap } from '../api/queries';
import { EmptyState, ListSkeleton } from '../components/ListStates';
import { PageHeader } from '../components/PageHeader';
import { apiErrorMessage } from '../lib/apiError';

const NAME_MAX = 120;

const plural = (n: number, word: string) => `${n} ${word}${n > 1 ? 's' : ''}`;
const usage = (c: AdminCommitteeDto) =>
  [
    c.clubCount === 0 ? 'Aucun club' : plural(c.clubCount, 'club'),
    ...(c.competitionCount > 0 ? [plural(c.competitionCount, 'compétition')] : []),
  ].join(' · ');

/** What the open dialog is about; `null` committee = creation. */
type Dialog =
  | { kind: 'form'; committee: AdminCommitteeDto | null; parentId: string | null }
  | { kind: 'clubs'; committee: AdminCommitteeDto }
  | { kind: 'delete'; committee: AdminCommitteeDto };

const dialogTitle = (dialog: Dialog): string => {
  if (dialog.kind === 'clubs') return `Clubs : ${dialog.committee.name}`;
  if (dialog.kind === 'delete') return 'Confirmer la suppression';
  return dialog.committee ? 'Modifier le comité' : 'Nouveau comité';
};

/** One change on the committees: every write answers the whole list. */
function useCommitteeChange(message: string, onDone: () => void) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (run: () => Promise<AdminCommitteesDto>) => run(),
    onSuccess: (list) => {
      qc.setQueryData(committeesQuery.queryKey, list);
      // Clubs show the name of their committee.
      for (const key of ['audit', 'clubs', 'club', 'committee-clubs']) {
        void qc.invalidateQueries({ queryKey: ['admin', key] });
      }
      notifications.show({ color: 'green', message });
      onDone();
    },
  });
}

function CommitteeForm({
  committee,
  parentId,
  committees,
  onClose,
}: {
  committee: AdminCommitteeDto | null;
  parentId: string | null;
  committees: AdminCommitteeDto[];
  onClose: () => void;
}) {
  const save = useCommitteeChange(committee ? 'Comité modifié' : 'Comité ajouté', onClose);
  const form = useForm<{ name: string; parentId: string | null }>({
    initialValues: { name: committee?.name ?? '', parentId },
    validate: { name: (v) => (v.trim().length < 2 ? 'Nom trop court' : null) },
  });
  // A committee that has departments under it has to stay regional.
  const hasChildren = committees.some((c) => c.parentId === committee?.id);

  const submit = form.onSubmit((values) => {
    const body = { name: values.name.trim(), parentId: values.parentId };
    save.mutate(() =>
      unwrap(
        committee
          ? adminCommitteesControllerUpdate({ path: { id: committee.id }, body })
          : adminCommitteesControllerCreate({ body }),
      ),
    );
  });

  return (
    <form onSubmit={submit}>
      <Stack>
        <TextInput
          label="Nom du comité"
          withAsterisk
          maxLength={NAME_MAX}
          data-autofocus
          {...form.getInputProps('name')}
        />
        <Select
          label="Comité régional de rattachement"
          description={
            hasChildren
              ? 'Des comités départementaux lui sont rattachés : il reste régional.'
              : 'À remplir pour un comité départemental, à laisser vide pour un comité régional.'
          }
          placeholder="Aucun : comité régional"
          clearable
          searchable
          disabled={hasChildren}
          data={committees
            .filter((c) => c.parentId === null && c.id !== committee?.id)
            .map((c) => ({ value: c.id, label: c.name }))}
          {...form.getInputProps('parentId')}
        />
        {save.isError && (
          <Alert color="red">{apiErrorMessage(save.error, "Échec de l'enregistrement")}</Alert>
        )}
        <Group justify="flex-end">
          <Button variant="default" onClick={onClose}>
            Annuler
          </Button>
          <Button type="submit" loading={save.isPending}>
            Enregistrer
          </Button>
        </Group>
      </Stack>
    </form>
  );
}

function ClubsForm({
  committee,
  committees,
  clubs,
  onClose,
}: {
  committee: AdminCommitteeDto;
  committees: AdminCommitteeDto[];
  clubs: AdminCommitteeClubDto[];
  onClose: () => void;
}) {
  const save = useCommitteeChange('Clubs du comité mis à jour', onClose);
  const [clubIds, setClubIds] = useState(() =>
    clubs.filter((c) => c.committeeId === committee.id).map((c) => c.id),
  );
  const options = (committeeId: string | null) =>
    clubs.filter((c) => c.committeeId === committeeId).map((c) => ({ value: c.id, label: c.name }));
  const others = committees.filter((c) => c.id !== committee.id);
  const moved = clubs.filter(
    (c) => clubIds.includes(c.id) && c.committeeId !== null && c.committeeId !== committee.id,
  );

  return (
    <Stack>
      <MultiSelect
        label="Clubs rattachés"
        description="Cherchez un club pour l'ajouter ; retirez-le pour le détacher."
        placeholder="Nom du club"
        searchable
        limit={50}
        nothingFoundMessage="Aucun club"
        value={clubIds}
        onChange={setClubIds}
        data={[
          { group: 'Sans comité', items: options(null) },
          { group: committee.name, items: options(committee.id) },
          ...others.map((c) => ({ group: c.name, items: options(c.id) })),
        ].filter((g) => g.items.length > 0)}
      />
      {moved.length > 0 && (
        <Alert color="orange">
          Déjà rattachés ailleurs, ils changeront de comité : {moved.map((c) => c.name).join(', ')}.
        </Alert>
      )}
      {save.isError && (
        <Alert color="red">{apiErrorMessage(save.error, "Échec de l'enregistrement")}</Alert>
      )}
      <Group justify="flex-end">
        <Button variant="default" onClick={onClose}>
          Annuler
        </Button>
        <Button
          loading={save.isPending}
          onClick={() =>
            save.mutate(() =>
              unwrap(
                adminCommitteesControllerSetClubs({
                  path: { id: committee.id },
                  body: { clubIds },
                }),
              ),
            )
          }
        >
          Enregistrer
        </Button>
      </Group>
    </Stack>
  );
}

/** Loads the clubs afresh: the form starts from what is attached right now. */
function ClubsDialog(props: {
  committee: AdminCommitteeDto;
  committees: AdminCommitteeDto[];
  onClose: () => void;
}) {
  const clubs = useQuery({ ...committeeClubsQuery, gcTime: 0, staleTime: 0 });
  if (clubs.isError) {
    return (
      <Alert color="red">{apiErrorMessage(clubs.error, 'Impossible de charger les clubs.')}</Alert>
    );
  }
  if (!clubs.data) return <ListSkeleton rows={2} />;
  return <ClubsForm {...props} clubs={clubs.data} />;
}

function DeleteConfirm({
  committee,
  onClose,
}: {
  committee: AdminCommitteeDto;
  onClose: () => void;
}) {
  const remove = useCommitteeChange('Comité supprimé', onClose);
  return (
    <Stack>
      <Text size="sm">Le comité « {committee.name} » sera supprimé définitivement.</Text>
      {remove.isError && (
        <Alert color="red">{apiErrorMessage(remove.error, 'Suppression impossible')}</Alert>
      )}
      <Group justify="flex-end">
        <Button variant="default" onClick={onClose}>
          Annuler
        </Button>
        <Button
          color="red"
          loading={remove.isPending}
          onClick={() =>
            remove.mutate(() =>
              unwrap(adminCommitteesControllerDelete({ path: { id: committee.id } })),
            )
          }
        >
          Supprimer définitivement
        </Button>
      </Group>
    </Stack>
  );
}

/** Regional committees, their departmental ones, and the clubs of each (#649). */
export function CommitteesPage() {
  const list = useQuery(committeesQuery);
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const close = () => setDialog(null);
  const committees = list.data?.committees ?? [];
  const childrenOf = (id: string) => committees.filter((c) => c.parentId === id);
  const unattached = list.data?.unattachedClubCount ?? 0;

  const actions = (c: AdminCommitteeDto) => (
    <Group gap="xs">
      <Button
        size="xs"
        variant="light"
        aria-label={`Clubs de ${c.name}`}
        onClick={() => setDialog({ kind: 'clubs', committee: c })}
      >
        Clubs
      </Button>
      <Button
        size="xs"
        variant="default"
        aria-label={`Modifier ${c.name}`}
        onClick={() => setDialog({ kind: 'form', committee: c, parentId: c.parentId })}
      >
        Modifier
      </Button>
      {c.clubCount + c.competitionCount === 0 && childrenOf(c.id).length === 0 && (
        <Button
          size="xs"
          color="red"
          variant="light"
          aria-label={`Supprimer ${c.name}`}
          onClick={() => setDialog({ kind: 'delete', committee: c })}
        >
          Supprimer
        </Button>
      )}
    </Group>
  );

  return (
    <Stack>
      <PageHeader
        title="Comités"
        description="Les comités régionaux, leurs comités départementaux et les clubs qui y sont rattachés."
        actions={
          <Button onClick={() => setDialog({ kind: 'form', committee: null, parentId: null })}>
            Nouveau comité
          </Button>
        }
      />
      {list.isError && (
        <Alert color="red">
          {apiErrorMessage(list.error, 'Impossible de charger les comités.')}
        </Alert>
      )}
      {list.isPending && <ListSkeleton rows={4} />}
      {list.data && unattached > 0 && (
        <Text size="sm" c="dimmed">
          {unattached > 1
            ? `${unattached} clubs ne sont rattachés à aucun comité.`
            : "1 club n'est rattaché à aucun comité."}
        </Text>
      )}
      {list.data && committees.length === 0 && (
        <EmptyState title="Aucun comité">
          Commencez par les comités régionaux, puis ajoutez les départements.
        </EmptyState>
      )}
      {committees
        .filter((c) => c.parentId === null)
        .map((region) => (
          <Card
            key={region.id}
            withBorder
            component="section"
            aria-labelledby={`committee-${region.id}`}
          >
            <Stack gap="sm">
              <Group justify="space-between" gap="xs">
                <Stack gap={2} miw={0} style={{ flex: '1 1 14rem' }}>
                  <Title order={2} size="h4" id={`committee-${region.id}`}>
                    {region.name}
                  </Title>
                  <Text size="xs" c="dimmed">
                    Comité régional · {usage(region)}
                  </Text>
                </Stack>
                {actions(region)}
              </Group>
              {childrenOf(region.id).length > 0 && <Divider />}
              {childrenOf(region.id).map((c) => (
                <Group key={c.id} justify="space-between" gap="xs">
                  <Stack gap={2} miw={0} style={{ flex: '1 1 14rem' }}>
                    <Text fw={500}>{c.name}</Text>
                    <Text size="xs" c="dimmed">
                      {usage(c)}
                    </Text>
                  </Stack>
                  {actions(c)}
                </Group>
              ))}
              <Group>
                <Button
                  size="xs"
                  variant="light"
                  aria-label={`Ajouter un comité départemental à ${region.name}`}
                  onClick={() => setDialog({ kind: 'form', committee: null, parentId: region.id })}
                >
                  Ajouter un comité départemental
                </Button>
              </Group>
            </Stack>
          </Card>
        ))}
      <Modal opened={dialog !== null} onClose={close} title={dialog && dialogTitle(dialog)}>
        {dialog?.kind === 'form' && (
          <CommitteeForm
            committee={dialog.committee}
            parentId={dialog.parentId}
            committees={committees}
            onClose={close}
          />
        )}
        {dialog?.kind === 'clubs' && (
          <ClubsDialog committee={dialog.committee} committees={committees} onClose={close} />
        )}
        {dialog?.kind === 'delete' && (
          <DeleteConfirm committee={dialog.committee} onClose={close} />
        )}
      </Modal>
    </Stack>
  );
}
