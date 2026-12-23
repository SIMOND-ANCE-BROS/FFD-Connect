import {
  ActionIcon,
  Alert,
  Badge,
  Button,
  Card,
  Checkbox,
  Divider,
  Group,
  Modal,
  Stack,
  Switch,
  TagsInput,
  Text,
  TextInput,
  Title,
} from '@mantine/core';
import { useForm } from '@mantine/form';
import { notifications } from '@mantine/notifications';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import {
  adminDisciplinesControllerCreateDiscipline,
  adminDisciplinesControllerCreateDomain,
  adminDisciplinesControllerDeleteDiscipline,
  adminDisciplinesControllerDeleteDomain,
  adminDisciplinesControllerUpdateDiscipline,
  adminDisciplinesControllerUpdateDomain,
} from '../api/generated/sdk.gen';
import type {
  AdminDanceDomainDto,
  AdminDisciplineCatalogDto,
  AdminDisciplineDto,
} from '../api/generated/types.gen';
import { disciplineCatalogQuery, unwrap } from '../api/queries';
import { EmptyState, ListSkeleton } from '../components/ListStates';
import { PageHeader } from '../components/PageHeader';
import { apiErrorMessage } from '../lib/apiError';
import { CAPABILITY_LABELS, CAPABILITY_OPTIONS, isCapability } from '../lib/danceCapabilities';

const LABEL_MAX = 80;

const validateLabel = (value: string) => (value.trim().length < 2 ? 'Nom trop court' : null);

const plural = (n: number, word: string) => `${n} ${word}${n > 1 ? 's' : ''}`;
const usage = (d: AdminDisciplineDto) =>
  d.clubCount + d.userCount === 0
    ? 'Jamais utilisée'
    : `${plural(d.clubCount, 'club')}, ${plural(d.userCount, 'danseur')}`;

/** What the open dialog is about; `null` record = creation. */
type Dialog =
  | { kind: 'domain'; domain: AdminDanceDomainDto | null }
  | { kind: 'discipline'; domain: AdminDanceDomainDto; discipline: AdminDisciplineDto | null }
  | { kind: 'delete'; label: string; run: () => Promise<AdminDisciplineCatalogDto> };

/** One catalogue change: every write answers the whole catalogue. */
function useCatalogChange(message: string, onDone?: () => void) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (run: () => Promise<AdminDisciplineCatalogDto>) => run(),
    onSuccess: (catalog) => {
      qc.setQueryData(disciplineCatalogQuery.queryKey, catalog);
      void qc.invalidateQueries({ queryKey: ['admin', 'audit'] });
      void qc.invalidateQueries({ queryKey: ['admin', 'club-disciplines'] });
      notifications.show({ color: 'green', message });
      onDone?.();
    },
  });
}

function FormFooter({ pending, onClose }: { pending: boolean; onClose: () => void }) {
  return (
    <Group justify="flex-end">
      <Button variant="default" onClick={onClose}>
        Annuler
      </Button>
      <Button type="submit" loading={pending}>
        Enregistrer
      </Button>
    </Group>
  );
}

function DomainForm({
  domain,
  onClose,
}: {
  domain: AdminDanceDomainDto | null;
  onClose: () => void;
}) {
  const save = useCatalogChange(domain ? 'Domaine modifié' : 'Domaine ajouté', onClose);
  const form = useForm<{ label: string; capabilities: string[] }>({
    initialValues: { label: domain?.label ?? '', capabilities: domain?.capabilities ?? [] },
    validate: { label: validateLabel },
  });
  const removed = (domain?.capabilities ?? []).filter((c) => !form.values.capabilities.includes(c));

  const submit = form.onSubmit(({ label, capabilities }) => {
    const body = { label: label.trim(), capabilities: capabilities.filter(isCapability) };
    save.mutate(() =>
      unwrap(
        domain
          ? adminDisciplinesControllerUpdateDomain({ path: { id: domain.id }, body })
          : adminDisciplinesControllerCreateDomain({ body }),
      ),
    );
  });

  return (
    <form onSubmit={submit}>
      <Stack>
        <TextInput
          label="Nom du domaine"
          withAsterisk
          maxLength={LABEL_MAX}
          data-autofocus
          {...form.getInputProps('label')}
        />
        <Checkbox.Group
          label="Capacités"
          description="Fonctions de l'app utiles à ce domaine. Les écrans des autres sont masqués."
          {...form.getInputProps('capabilities')}
        >
          <Stack gap="xs" mt="xs">
            {CAPABILITY_OPTIONS.map((o) => (
              <Checkbox key={o.value} value={o.value} label={o.label} />
            ))}
          </Stack>
        </Checkbox.Group>
        {removed.length > 0 && (
          <Alert color="orange">
            Les danseurs et les clubs de ce domaine ne verront plus :{' '}
            {removed.map((c) => CAPABILITY_LABELS[c]).join(', ')}.
          </Alert>
        )}
        {save.isError && (
          <Alert color="red">{apiErrorMessage(save.error, "Échec de l'enregistrement")}</Alert>
        )}
        <FormFooter pending={save.isPending} onClose={onClose} />
      </Stack>
    </form>
  );
}

function DisciplineForm({
  domain,
  discipline,
  onClose,
}: {
  domain: AdminDanceDomainDto;
  discipline: AdminDisciplineDto | null;
  onClose: () => void;
}) {
  const save = useCatalogChange(discipline ? 'Discipline modifiée' : 'Discipline ajoutée', onClose);
  const form = useForm({
    initialValues: {
      label: discipline?.label ?? '',
      aliases: discipline?.aliases ?? [],
      active: discipline?.active ?? true,
    },
    validate: { label: validateLabel },
  });

  const submit = form.onSubmit(({ label, aliases, active }) => {
    const body = { label: label.trim(), aliases };
    save.mutate(() =>
      unwrap(
        discipline
          ? adminDisciplinesControllerUpdateDiscipline({
              path: { id: discipline.id },
              body: { ...body, active },
            })
          : adminDisciplinesControllerCreateDiscipline({ body: { ...body, domainId: domain.id } }),
      ),
    );
  });

  return (
    <form onSubmit={submit}>
      <Stack>
        <Text size="sm" c="dimmed">
          Domaine : {domain.label}
        </Text>
        <TextInput
          label="Nom de la discipline"
          withAsterisk
          maxLength={LABEL_MAX}
          data-autofocus
          {...form.getInputProps('label')}
        />
        <TagsInput
          label="Autres saisies reconnues"
          description="Entrée pour ajouter. Accents, majuscules et espaces sont ignorés ; le nom est toujours reconnu."
          maxTags={50}
          acceptValueOnBlur
          {...form.getInputProps('aliases')}
        />
        {discipline && (
          <Switch
            label="Proposée dans l'app"
            description="Désactivée, elle n'est plus proposée, mais reste sur les clubs et les danseurs qui l'ont."
            {...form.getInputProps('active', { type: 'checkbox' })}
          />
        )}
        {save.isError && (
          <Alert color="red">{apiErrorMessage(save.error, "Échec de l'enregistrement")}</Alert>
        )}
        <FormFooter pending={save.isPending} onClose={onClose} />
      </Stack>
    </form>
  );
}

function DeleteConfirm({
  label,
  run,
  onClose,
}: {
  label: string;
  run: () => Promise<AdminDisciplineCatalogDto>;
  onClose: () => void;
}) {
  const remove = useCatalogChange('Suppression effectuée', onClose);
  return (
    <Stack>
      <Text size="sm">« {label} » sera supprimé définitivement.</Text>
      {remove.isError && (
        <Alert color="red">{apiErrorMessage(remove.error, 'Suppression impossible')}</Alert>
      )}
      <Group justify="flex-end">
        <Button variant="default" onClick={onClose}>
          Annuler
        </Button>
        <Button color="red" loading={remove.isPending} onClick={() => remove.mutate(run)}>
          Supprimer définitivement
        </Button>
      </Group>
    </Stack>
  );
}

function MoveButtons({
  label,
  index,
  count,
  disabled,
  onMove,
}: {
  label: string;
  index: number;
  count: number;
  disabled: boolean;
  /** New 1-based rank. */
  onMove: (position: number) => void;
}) {
  return (
    <Group gap={4} wrap="nowrap">
      <ActionIcon
        variant="default"
        aria-label={`Monter ${label}`}
        disabled={disabled || index === 0}
        onClick={() => onMove(index)}
      >
        ↑
      </ActionIcon>
      <ActionIcon
        variant="default"
        aria-label={`Descendre ${label}`}
        disabled={disabled || index === count - 1}
        onClick={() => onMove(index + 2)}
      >
        ↓
      </ActionIcon>
    </Group>
  );
}

const dialogTitle = (dialog: Dialog): string => {
  if (dialog.kind === 'delete') return 'Confirmer la suppression';
  if (dialog.kind === 'domain') return dialog.domain ? 'Modifier le domaine' : 'Nouveau domaine';
  return dialog.discipline ? 'Modifier la discipline' : 'Nouvelle discipline';
};

/** Catalogue of dance domains and disciplines (ADR-0026, #1027). */
export function DisciplinesPage() {
  const catalog = useQuery(disciplineCatalogQuery);
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const move = useCatalogChange('Ordre mis à jour');
  const close = () => setDialog(null);

  const moveDomain = (id: string, position: number) =>
    move.mutate(() =>
      unwrap(adminDisciplinesControllerUpdateDomain({ path: { id }, body: { position } })),
    );
  const moveDiscipline = (id: string, position: number) =>
    move.mutate(() =>
      unwrap(adminDisciplinesControllerUpdateDiscipline({ path: { id }, body: { position } })),
    );

  const domains = catalog.data?.domains ?? [];

  return (
    <Stack>
      <PageHeader
        title="Disciplines"
        description="Domaines de danse et disciplines proposés dans l'app. Un changement peut mettre une heure à apparaître chez tout le monde."
        actions={
          <Button onClick={() => setDialog({ kind: 'domain', domain: null })}>
            Ajouter un domaine
          </Button>
        }
      />
      {move.isError && (
        <Alert color="red">{apiErrorMessage(move.error, 'Déplacement impossible')}</Alert>
      )}
      {catalog.isPending && <ListSkeleton />}
      {catalog.isError && (
        <Alert color="red">
          {apiErrorMessage(catalog.error, 'Impossible de charger les disciplines.')}
        </Alert>
      )}
      {catalog.isSuccess && domains.length === 0 && <EmptyState title="Aucun domaine" />}
      {domains.map((domain, domainIndex) => (
        <Card key={domain.id} withBorder component="section" aria-label={domain.label}>
          <Stack gap="sm">
            <Group justify="space-between" align="flex-start">
              <Stack gap={4}>
                <Title order={2} size="h4">
                  {domain.label}
                </Title>
                <Text size="xs" c="dimmed">
                  Code {domain.code}
                </Text>
              </Stack>
              <Group gap="xs">
                <MoveButtons
                  label={domain.label}
                  index={domainIndex}
                  count={domains.length}
                  disabled={move.isPending}
                  onMove={(position) => moveDomain(domain.id, position)}
                />
                <Button
                  size="xs"
                  variant="default"
                  aria-label={`Modifier ${domain.label}`}
                  onClick={() => setDialog({ kind: 'domain', domain })}
                >
                  Modifier
                </Button>
                {domain.disciplines.length === 0 && (
                  <Button
                    size="xs"
                    color="red"
                    variant="light"
                    aria-label={`Supprimer ${domain.label}`}
                    onClick={() =>
                      setDialog({
                        kind: 'delete',
                        label: domain.label,
                        run: () =>
                          unwrap(
                            adminDisciplinesControllerDeleteDomain({ path: { id: domain.id } }),
                          ),
                      })
                    }
                  >
                    Supprimer
                  </Button>
                )}
              </Group>
            </Group>
            <Group gap={6}>
              {domain.capabilities.map((c) => (
                <Badge key={c} variant="light">
                  {CAPABILITY_LABELS[c]}
                </Badge>
              ))}
              {domain.capabilities.length === 0 && (
                <Text size="sm" c="dimmed">
                  Aucune capacité : seules les fonctions communes sont affichées.
                </Text>
              )}
            </Group>
            <Divider />
            {domain.disciplines.map((d, index) => (
              <Group key={d.id} justify="space-between" gap="xs">
                <Stack gap={2} miw={0} style={{ flex: '1 1 14rem' }}>
                  <Group gap="xs">
                    <Text fw={500}>{d.label}</Text>
                    {!d.active && (
                      <Badge color="gray" variant="light">
                        Désactivée
                      </Badge>
                    )}
                  </Group>
                  <Text size="xs" c="dimmed">
                    Code {d.code} · {usage(d)}
                  </Text>
                </Stack>
                <Group gap="xs">
                  <MoveButtons
                    label={d.label}
                    index={index}
                    count={domain.disciplines.length}
                    disabled={move.isPending}
                    onMove={(position) => moveDiscipline(d.id, position)}
                  />
                  <Button
                    size="xs"
                    variant="default"
                    aria-label={`Modifier ${d.label}`}
                    onClick={() => setDialog({ kind: 'discipline', domain, discipline: d })}
                  >
                    Modifier
                  </Button>
                  {d.clubCount + d.userCount === 0 && (
                    <Button
                      size="xs"
                      color="red"
                      variant="light"
                      aria-label={`Supprimer ${d.label}`}
                      onClick={() =>
                        setDialog({
                          kind: 'delete',
                          label: d.label,
                          run: () =>
                            unwrap(
                              adminDisciplinesControllerDeleteDiscipline({ path: { id: d.id } }),
                            ),
                        })
                      }
                    >
                      Supprimer
                    </Button>
                  )}
                </Group>
              </Group>
            ))}
            {domain.disciplines.length === 0 && (
              <Text size="sm" c="dimmed">
                Aucune discipline dans ce domaine.
              </Text>
            )}
            <Group>
              <Button
                size="xs"
                variant="light"
                aria-label={`Ajouter une discipline à ${domain.label}`}
                onClick={() => setDialog({ kind: 'discipline', domain, discipline: null })}
              >
                Ajouter une discipline
              </Button>
            </Group>
          </Stack>
        </Card>
      ))}
      <Modal opened={dialog !== null} onClose={close} title={dialog && dialogTitle(dialog)}>
        {dialog?.kind === 'domain' && <DomainForm domain={dialog.domain} onClose={close} />}
        {dialog?.kind === 'discipline' && (
          <DisciplineForm domain={dialog.domain} discipline={dialog.discipline} onClose={close} />
        )}
        {dialog?.kind === 'delete' && (
          <DeleteConfirm label={dialog.label} run={dialog.run} onClose={close} />
        )}
      </Modal>
    </Stack>
  );
}
