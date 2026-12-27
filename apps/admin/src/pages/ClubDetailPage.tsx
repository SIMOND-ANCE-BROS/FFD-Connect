import { BackToList } from '../components/BackToList';
import { PageHeader } from '../components/PageHeader';
import {
  Alert,
  Anchor,
  Badge,
  Button,
  Card,
  Group,
  List,
  Modal,
  Select,
  SimpleGrid,
  Stack,
  Table,
  Text,
  TextInput,
  Title,
} from '@mantine/core';
import { useForm } from '@mantine/form';
import { notifications } from '@mantine/notifications';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { ListSkeleton } from '../components/ListStates';
import {
  adminControllerDeleteClub,
  adminControllerSetClubStatus,
  adminControllerUpdateClub,
} from '../api/generated/sdk.gen';
import type {
  AdminClubDetailDto,
  ClubRegistrationMode,
  PaymentProvider,
} from '../api/generated/types.gen';
import { clubQuery, ensureOk, unwrap } from '../api/queries';
import { AdminHistory } from '../components/AdminHistory';
import { ClubDisciplinesCard } from '../components/ClubDisciplinesCard';
import { ConfirmChangesModal } from '../components/ConfirmChangesModal';
import { LinkMemberModal } from '../components/LinkMemberModal';
import { BlockFormActions, FactList, RecordBlock } from '../components/RecordBlock';
import { RecordTabs } from '../components/RecordTabs';
import { StoreReviewBlockedModal, StoreReviewNotice } from '../components/StoreReview';
import {
  extraRoleLabels,
  PAYMENT_PROVIDER_LABELS,
  paymentConfigured,
  paymentProviderLabel,
  REGISTRATION_MODE_LABELS,
  ROLE_LABELS,
} from '../lib/labels';
import { protectedActionError, type ProtectedAction } from '../lib/storeReview';
import { formatParisDateTime, formatParisDay } from '../lib/parisDate';

interface ClubFields {
  name: string;
  registrationMode: ClubRegistrationMode;
  paymentProvider: PaymentProvider;
}

type UsageKey =
  | 'memberCount'
  | 'clubAccountCount'
  | 'competitionCount'
  | 'partnershipCount'
  | 'soloTeamCount';

/** [singular, plural] for each thing that blocks a deletion. */
const USAGE_LABELS: Record<UsageKey, [string, string]> = {
  memberCount: ['membre', 'membres'],
  clubAccountCount: ['compte Club', 'comptes Club'],
  competitionCount: ['compétition organisée', 'compétitions organisées'],
  partnershipCount: ['couple rattaché', 'couples rattachés'],
  soloTeamCount: ['équipe solo', 'équipes solo'],
};
const USAGE_KEYS = Object.keys(USAGE_LABELS) as UsageKey[];

/** Non-zero usage lines, from the club detail or from a 409 body. */
function usageLines(source: unknown): string[] {
  if (typeof source !== 'object' || source === null) return [];
  const counts = source as Partial<Record<UsageKey, unknown>>;
  return USAGE_KEYS.flatMap((key) => {
    const n = counts[key];
    if (typeof n !== 'number' || n === 0) return [];
    const [one, many] = USAGE_LABELS[key];
    return [`${n} ${n > 1 ? many : one}`];
  });
}

const MODE_OPTIONS = (Object.keys(REGISTRATION_MODE_LABELS) as ClubRegistrationMode[]).map(
  (value) => ({ value, label: REGISTRATION_MODE_LABELS[value] }),
);

const PAYMENT_PROVIDER_OPTIONS = (Object.keys(PAYMENT_PROVIDER_LABELS) as PaymentProvider[]).map(
  (value) => ({ value, label: PAYMENT_PROVIDER_LABELS[value] }),
);

/** Name, registrations and payment; starts from the values shown when it opens. */
function ClubForm({
  club,
  onReview,
  onCancel,
}: {
  club: AdminClubDetailDto;
  onReview: (changes: Partial<ClubFields>) => void;
  onCancel: () => void;
}) {
  const [initial] = useState<ClubFields>(() => ({
    name: club.name,
    registrationMode: club.registrationMode,
    paymentProvider: club.paymentProvider,
  }));
  const form = useForm<ClubFields>({
    initialValues: initial,
    validate: { name: (v) => (v.trim().length >= 2 ? null : 'Nom trop court') },
  });
  const submit = form.onSubmit((v) => {
    const changes: Partial<ClubFields> = {};
    if (v.name.trim() !== initial.name) changes.name = v.name.trim();
    if (v.registrationMode !== initial.registrationMode)
      changes.registrationMode = v.registrationMode;
    if (v.paymentProvider !== initial.paymentProvider) changes.paymentProvider = v.paymentProvider;
    if (Object.keys(changes).length) onReview(changes);
    else onCancel();
  });
  return (
    <form onSubmit={submit}>
      <Stack gap="md">
        <SimpleGrid cols={{ base: 1, sm: 3 }}>
          <TextInput label="Nom du club" withAsterisk {...form.getInputProps('name')} />
          <Select
            label="Mode d'inscription"
            allowDeselect={false}
            data={MODE_OPTIONS}
            {...form.getInputProps('registrationMode')}
          />
          <Select
            label="Paiement en ligne"
            description="Connecteur utilisé pour encaisser les places"
            allowDeselect={false}
            data={PAYMENT_PROVIDER_OPTIONS}
            {...form.getInputProps('paymentProvider')}
          />
        </SimpleGrid>
        <BlockFormActions onCancel={onCancel} />
      </Stack>
    </form>
  );
}

/** Changes waiting for the confirmation; `close` ends the edition. */
interface PendingSave {
  changes: Partial<ClubFields>;
  close: () => void;
}

export function ClubDetailPage() {
  const { id = '' } = useParams();
  // Another club starts afresh: no draft or open dialog carries over.
  return <ClubRecord key={id} id={id} />;
}

function ClubRecord({ id }: { id: string }) {
  const navigate = useNavigate();
  const qc = useQueryClient();
  const club = useQuery(clubQuery(id));
  const [pending, setPending] = useState<PendingSave | null>(null);
  const [statusOpen, setStatusOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [linkOpen, setLinkOpen] = useState(false);
  const [blocked, setBlocked] = useState<ProtectedAction | null>(null);

  const applyUpdate = (updated: AdminClubDetailDto) => {
    qc.setQueryData(clubQuery(id).queryKey, updated);
    void qc.invalidateQueries({ queryKey: ['admin', 'clubs'] });
    void qc.invalidateQueries({ queryKey: ['admin', 'audit'] });
  };

  const save = useMutation({
    mutationFn: ({ changes }: PendingSave) =>
      unwrap(adminControllerUpdateClub({ path: { id }, body: changes })),
    onSuccess: (updated, { close }) => {
      applyUpdate(updated);
      // A rename rewrites the club name on every member.
      void qc.invalidateQueries({ queryKey: ['admin', 'users'] });
      void qc.invalidateQueries({ queryKey: ['admin', 'user'] });
      setPending(null);
      close();
      notifications.show({ color: 'green', message: 'Club mis à jour' });
    },
  });

  const setStatus = useMutation({
    mutationFn: (active: boolean) =>
      unwrap(adminControllerSetClubStatus({ path: { id }, body: { active } })),
    onSuccess: (updated) => {
      applyUpdate(updated);
      setStatusOpen(false);
      setDeleteOpen(false);
      notifications.show({
        color: 'green',
        message: updated.disabledAt ? 'Club désactivé' : 'Club réactivé',
      });
    },
    onError: (e) =>
      notifications.show({
        color: 'red',
        message: protectedActionError(
          e,
          { isStoreReview: club.data?.isStoreReview === true, target: 'club', action: 'disable' },
          'Changement de statut impossible',
        ),
      }),
  });

  const remove = useMutation({
    mutationFn: () => ensureOk(adminControllerDeleteClub({ path: { id } })),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['admin', 'clubs'] });
      notifications.show({ color: 'green', message: 'Club supprimé' });
      void qc.invalidateQueries({ queryKey: ['admin', 'audit'] });
      navigate('/clubs', { replace: true });
      qc.removeQueries({ queryKey: clubQuery(id).queryKey });
    },
    // A 409 means the club filled up since it was loaded: refresh the danger zone.
    onError: () => void qc.invalidateQueries({ queryKey: clubQuery(id).queryKey }),
  });

  if (club.isError) return <Alert color="red">Club introuvable ou erreur serveur.</Alert>;
  if (!club.data) return <ListSkeleton rows={5} />;
  const c = club.data;
  const disabled = c.disabledAt !== null;
  const blocking = usageLines(c);
  const storeReview = c.isStoreReview;
  // The store-review club can be neither deleted nor disabled: explain it
  // instead of opening a flow the API would refuse. Reactivation stays open.
  const openStatus = () => (storeReview && !disabled ? setBlocked('disable') : setStatusOpen(true));
  const openDelete = () => (storeReview ? setBlocked('delete') : setDeleteOpen(true));
  // Counts only come with a 409; a network or server failure keeps the retry button.
  const deleteBlockers = remove.isError ? usageLines(remove.error) : [];

  const closeDelete = () => {
    setDeleteOpen(false);
    remove.reset();
  };

  const configured = paymentConfigured(c);
  const payment = `${paymentProviderLabel(c.paymentProvider)}${
    configured === null ? '' : configured ? ' (configuré)' : ' (non configuré)'
  }`;

  const profile = (
    <>
      <RecordBlock
        title="Nom, inscriptions et paiement"
        form={(close) => (
          <ClubForm
            club={c}
            onCancel={close}
            onReview={(changes) => {
              save.reset();
              setPending({ changes, close });
            }}
          />
        )}
      >
        <FactList
          facts={[
            { label: 'Nom du club', value: c.name },
            { label: "Mode d'inscription", value: REGISTRATION_MODE_LABELS[c.registrationMode] },
            { label: 'Paiement en ligne', value: payment },
          ]}
        />
      </RecordBlock>
      <ClubDisciplinesCard clubId={id} />
    </>
  );

  const members = (
    <>
      <Group justify="space-between">
        <Title order={2} size="h4">
          Membres
        </Title>
        <Group gap="xs">
          {disabled && (
            <Text size="xs" c="dimmed">
              Club désactivé
            </Text>
          )}
          <Button variant="light" disabled={disabled} onClick={() => setLinkOpen(true)}>
            Lier un membre
          </Button>
        </Group>
      </Group>
      {c.members.length ? (
        <Table.ScrollContainer minWidth={560}>
          <Table>
            <Table.Thead>
              <Table.Tr>
                <Table.Th>Nom</Table.Th>
                <Table.Th>Email</Table.Th>
                <Table.Th>Rôle</Table.Th>
                <Table.Th>Statut</Table.Th>
              </Table.Tr>
            </Table.Thead>
            <Table.Tbody>
              {c.members.map((m) => (
                <Table.Tr key={m.id}>
                  <Table.Td>
                    <Anchor component={Link} to={`/users/${m.id}`}>
                      {m.lastName} {m.firstName}
                    </Anchor>
                  </Table.Td>
                  <Table.Td>{m.email}</Table.Td>
                  <Table.Td>
                    <Group gap={4}>
                      {ROLE_LABELS[m.role]}
                      {extraRoleLabels(m.extraRoles).map((l) => (
                        <Badge key={l} variant="outline" size="sm">
                          {l}
                        </Badge>
                      ))}
                    </Group>
                  </Table.Td>
                  <Table.Td>
                    {m.disabledAt ? (
                      <Badge color="red" variant="light">
                        Désactivé
                      </Badge>
                    ) : (
                      'Actif'
                    )}
                  </Table.Td>
                </Table.Tr>
              ))}
            </Table.Tbody>
          </Table>
        </Table.ScrollContainer>
      ) : (
        <Text size="sm" c="dimmed">
          Aucun membre.
        </Text>
      )}
      {c.members.length < c.memberCount + c.clubAccountCount && (
        <Text size="xs" c="dimmed">
          Liste limitée aux {c.members.length} premiers membres.
        </Text>
      )}
    </>
  );

  const access = (
    <Card withBorder>
      <Stack gap="md" align="flex-start">
        <Title order={2} size="h4">
          {disabled ? 'Réactiver ou supprimer' : 'Désactiver ou supprimer'}
        </Title>
        <Text size="sm">
          La désactivation coupe la connexion des comptes Club et se défait à tout moment ; les
          licenciés ne sont pas affectés. La suppression est définitive.
        </Text>
        {blocking.length ? (
          <>
            <Text size="sm">Ce club ne peut pas être supprimé, il compte encore :</Text>
            <List size="sm">
              {blocking.map((line) => (
                <List.Item key={line}>{line}</List.Item>
              ))}
            </List>
          </>
        ) : (
          <Text size="sm">Ce club est vide : il peut être supprimé définitivement.</Text>
        )}
        <Group gap="xs">
          {(blocking.length === 0 || disabled) && (
            <Button variant="light" color={disabled ? 'green' : 'red'} onClick={openStatus}>
              {disabled ? 'Réactiver le club' : 'Désactiver le club'}
            </Button>
          )}
          <Button
            color="red"
            variant="outline"
            disabled={blocking.length > 0 && !storeReview}
            onClick={openDelete}
          >
            Supprimer le club
          </Button>
          {blocking.length > 0 && !disabled && (
            <Button variant="light" color="red" onClick={openStatus}>
              Désactiver à la place
            </Button>
          )}
        </Group>
      </Stack>
    </Card>
  );

  return (
    <Stack>
      <BackToList listPath="/clubs" />
      <PageHeader
        title={c.name}
        badges={
          disabled && (
            <Badge color="red" variant="light">
              Désactivé
            </Badge>
          )
        }
      />
      {storeReview && <StoreReviewNotice target="club" />}
      {disabled && (
        <Alert color="red" title="Club désactivé">
          Depuis le {formatParisDateTime(c.disabledAt)}, ses comptes Club ne peuvent plus se
          connecter. Ses licenciés ne sont pas affectés.
        </Alert>
      )}
      <Card withBorder>
        <FactList
          facts={[
            { label: 'Membres', value: c.memberCount },
            { label: 'Comptes Club', value: c.clubAccountCount },
            {
              label: 'Comité',
              value: (
                <Anchor component={Link} to="/committees" fw={500}>
                  {c.committee?.name ?? 'Aucun, à rattacher'}
                </Anchor>
              ),
            },
            { label: 'Création', value: formatParisDay(c.createdAt) },
          ]}
        />
      </Card>
      <RecordTabs
        label="Parties de la fiche"
        tabs={[
          { value: 'profil', label: 'Profil', content: profile },
          { value: 'membres', label: 'Membres', content: members },
          { value: 'acces', label: 'Accès et suppression', content: access },
          {
            value: 'historique',
            label: 'Historique',
            content: <AdminHistory targetType="CLUB" id={c.id} />,
          },
        ]}
      />

      <StoreReviewBlockedModal target="club" action={blocked} onClose={() => setBlocked(null)} />

      <LinkMemberModal
        club={{ id: c.id, name: c.name }}
        opened={linkOpen}
        onClose={() => setLinkOpen(false)}
      />

      <ConfirmChangesModal
        changes={
          pending && {
            before: Object.fromEntries(
              Object.keys(pending.changes).map((k) => [k, c[k as keyof ClubFields]]),
            ),
            after: { ...pending.changes },
          }
        }
        note={
          pending?.changes.name !== undefined
            ? 'Le nouveau nom sera reporté sur les fiches des membres, leurs licences et les compétitions organisées par ce club.'
            : undefined
        }
        error={save.error}
        saving={save.isPending}
        onCancel={() => setPending(null)}
        onConfirm={() => pending && save.mutate(pending)}
      />

      <Modal
        opened={statusOpen}
        onClose={() => setStatusOpen(false)}
        title={disabled ? 'Réactiver ce club' : 'Désactiver ce club'}
      >
        <Stack>
          <Text size="sm">
            {disabled
              ? 'Les comptes Club de ce club pourront de nouveau se connecter.'
              : 'Les comptes Club de ce club sont déconnectés immédiatement et ne peuvent plus se connecter. Ses licenciés ne sont pas affectés.'}
          </Text>
          <Group justify="flex-end">
            <Button variant="default" onClick={() => setStatusOpen(false)}>
              Annuler
            </Button>
            <Button
              color={disabled ? 'green' : 'red'}
              loading={setStatus.isPending}
              onClick={() => setStatus.mutate(disabled)}
            >
              {disabled ? 'Réactiver' : 'Désactiver'}
            </Button>
          </Group>
        </Stack>
      </Modal>

      <Modal opened={deleteOpen} onClose={closeDelete} title="Supprimer ce club">
        <Stack>
          <Text size="sm">Le club « {c.name} » sera supprimé définitivement.</Text>
          {remove.isError && (
            <Alert
              color="red"
              title={protectedActionError(
                remove.error,
                { isStoreReview: storeReview, target: 'club', action: 'delete' },
                'Suppression impossible',
              )}
            >
              {deleteBlockers.length > 0 && (
                <List size="sm">
                  {deleteBlockers.map((line) => (
                    <List.Item key={line}>{line}</List.Item>
                  ))}
                </List>
              )}
            </Alert>
          )}
          <Group justify="flex-end">
            <Button variant="default" onClick={closeDelete}>
              Annuler
            </Button>
            {deleteBlockers.length > 0 && !disabled ? (
              <Button color="red" variant="light" onClick={() => setStatusOpen(true)}>
                Désactiver à la place
              </Button>
            ) : (
              <Button color="red" loading={remove.isPending} onClick={() => remove.mutate()}>
                Supprimer définitivement
              </Button>
            )}
          </Group>
        </Stack>
      </Modal>
    </Stack>
  );
}
