import { BackToList } from '../components/BackToList';
import { PageHeader } from '../components/PageHeader';
import {
  Alert,
  Anchor,
  Badge,
  Button,
  Card,
  Checkbox,
  Group,
  Modal,
  NumberInput,
  Select,
  SimpleGrid,
  Stack,
  Text,
  TextInput,
  Title,
} from '@mantine/core';
import { useForm, type UseFormReturnType } from '@mantine/form';
import { notifications } from '@mantine/notifications';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { type ReactNode, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { ListSkeleton } from '../components/ListStates';
import {
  adminControllerDeleteUser,
  adminControllerResendInvitation,
  adminControllerSetUserStatus,
  adminControllerUpdateUser,
} from '../api/generated/sdk.gen';
import type {
  AdminControllerUpdateUserData,
  AdminUserDetailDto,
  UserRole,
} from '../api/generated/types.gen';
import { clubOptionsQuery, ensureOk, referenceQuery, unwrap, userQuery } from '../api/queries';
import { AdminHistory } from '../components/AdminHistory';
import { ConfirmChangesModal } from '../components/ConfirmChangesModal';
import { HealthAccessHistory } from '../components/HealthAccessHistory';
import { BlockFormActions, FactList, RecordBlock } from '../components/RecordBlock';
import { RecordTabs } from '../components/RecordTabs';
import { StoreReviewBlockedModal, StoreReviewNotice } from '../components/StoreReview';
import { UserIdentifiers } from '../components/UserIdentifiers';
import { extraRoleLabels, ROLE_LABELS, passportLabel } from '../lib/labels';
import { changedFields, type EditableFields, withLegacy } from '../lib/diff';
import { formatLicenseValidUntil } from '../lib/licenseDate';
import { formatDiscipline } from '@ffd-connect/shared';
import { protectedActionError, type ProtectedAction } from '../lib/storeReview';
import { useSession } from '../session/sessionStore';
import { formatParisDateTime, formatParisDay } from '../lib/parisDate';

type UpdateBody = AdminControllerUpdateUserData['body'];

/**
 * The form holds plain strings while the DTO types reference-backed fields as
 * literal unions. Every Select only offers reference values (plus the legacy
 * one, which changedFields never sends unless the admin re-picks it), and the
 * backend validates the enum anyway, so this single widening cast is safe.
 */
function toUpdateBody(changes: Partial<EditableFields>): UpdateBody {
  return changes as UpdateBody;
}

const editableFields = (u: AdminUserDetailDto): EditableFields => ({
  firstName: u.firstName,
  lastName: u.lastName,
  clubId: u.clubId,
  category: u.category,
  ageGroup: u.ageGroup,
  passportLevelLatin: u.passportLevelLatin ?? null,
  passportLevelStandard: u.passportLevelStandard ?? null,
  competitionLevelLatin: u.competitionLevelLatin ?? null,
  competitionLevelStandard: u.competitionLevelStandard ?? null,
  nationalRanking: u.nationalRanking,
  role: u.role,
  extraRoles: u.extraRoles,
});

const NONE = 'Non renseigné';

/**
 * Form of one block. It holds the values read when « Modifier » was pressed:
 * a block saved meanwhile neither changes nor overwrites this one.
 */
function BlockForm({
  user,
  onReview,
  onCancel,
  children,
}: {
  user: AdminUserDetailDto;
  onReview: (changes: Partial<EditableFields>) => void;
  onCancel: () => void;
  children: (form: UseFormReturnType<EditableFields>) => ReactNode;
}) {
  const [initial] = useState(() => editableFields(user));
  const form = useForm<EditableFields>({
    initialValues: initial,
    // The backend rejects null names; block the save instead of a 400.
    validate: {
      firstName: (v) => (v.trim() ? null : 'Obligatoire'),
      lastName: (v) => (v.trim() ? null : 'Obligatoire'),
    },
  });
  const submit = form.onSubmit((values) => {
    const changes = changedFields(initial, values);
    if (Object.keys(changes).length) onReview(changes);
    else onCancel();
  });
  return (
    <form onSubmit={submit}>
      <Stack gap="md">
        {children(form)}
        <BlockFormActions onCancel={onCancel} />
      </Stack>
    </form>
  );
}

/** Changes of a block waiting for the confirmation; `close` ends its edition. */
interface PendingSave {
  changes: Partial<EditableFields>;
  close: () => void;
}

export function UserDetailPage() {
  const { id = '' } = useParams();
  // Another account starts afresh: no draft or open dialog carries over.
  return <UserRecord key={id} id={id} />;
}

function UserRecord({ id }: { id: string }) {
  const me = useSession((s) => s.user);
  const qc = useQueryClient();
  const user = useQuery(userQuery(id));
  const clubs = useQuery(clubOptionsQuery(user.data?.clubId));
  const ref = useQuery(referenceQuery);
  const [pending, setPending] = useState<PendingSave | null>(null);
  const navigate = useNavigate();
  const [statusOpen, setStatusOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [typedEmail, setTypedEmail] = useState('');
  const [blocked, setBlocked] = useState<ProtectedAction | null>(null);

  const save = useMutation({
    mutationFn: ({ changes }: PendingSave) =>
      unwrap(adminControllerUpdateUser({ path: { id }, body: toUpdateBody(changes) })),
    onSuccess: (updated, { close }) => {
      qc.setQueryData(userQuery(id).queryKey, updated);
      void qc.invalidateQueries({ queryKey: ['admin', 'users'] });
      void qc.invalidateQueries({ queryKey: ['admin', 'audit'] });
      setPending(null);
      close();
      notifications.show({ color: 'green', message: 'Fiche mise à jour' });
    },
  });

  const resend = useMutation({
    mutationFn: () => unwrap(adminControllerResendInvitation({ path: { id } })),
    onSuccess: (r) =>
      notifications.show(
        r.invitationSent
          ? { color: 'green', message: 'Invitation renvoyée' }
          : {
              color: 'orange',
              message: "Envoi de l'email impossible, réessayez plus tard",
            },
      ),
    onError: () => notifications.show({ color: 'red', message: 'Renvoi impossible' }),
  });

  const setStatus = useMutation({
    mutationFn: (active: boolean) =>
      unwrap(adminControllerSetUserStatus({ path: { id }, body: { active } })),
    onSuccess: (updated) => {
      qc.setQueryData(userQuery(id).queryKey, updated);
      void qc.invalidateQueries({ queryKey: ['admin', 'users'] });
      void qc.invalidateQueries({ queryKey: ['admin', 'audit'] });
      setStatusOpen(false);
      notifications.show({
        color: 'green',
        message: updated.disabledAt ? 'Compte désactivé' : 'Compte réactivé',
      });
    },
    onError: (e) =>
      notifications.show({
        color: 'red',
        message: protectedActionError(
          e,
          {
            isStoreReview: user.data?.isStoreReview === true,
            target: 'user',
            action: 'disable',
          },
          'Changement de statut impossible',
        ),
      }),
  });

  const remove = useMutation({
    mutationFn: (confirmEmail: string) =>
      ensureOk(adminControllerDeleteUser({ path: { id }, body: { confirmEmail } })),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['admin', 'users'] });
      void qc.invalidateQueries({ queryKey: ['admin', 'audit'] });
      notifications.show({ color: 'green', message: 'Compte supprimé' });
      navigate('/users', { replace: true });
      qc.removeQueries({ queryKey: userQuery(id).queryKey });
    },
  });

  // A failed refresh keeps the record, and the drafts, on screen.
  if (!user.data) {
    return user.isError ? (
      <Alert color="red">Utilisateur introuvable ou erreur serveur.</Alert>
    ) : (
      <ListSkeleton rows={5} />
    );
  }
  const u = user.data;
  const current = editableFields(u);
  const reference = ref.data;
  const isSelf = me?.id === u.id;
  const disabled = u.disabledAt != null;
  const storeReview = u.isStoreReview;
  // The store-review account can be neither deleted nor disabled: explain it
  // instead of opening a flow the API would refuse. Reactivation stays open.
  const openStatus = () => (storeReview && !disabled ? setBlocked('disable') : setStatusOpen(true));
  const openDelete = () => (storeReview ? setBlocked('delete') : setDeleteOpen(true));
  // lastLoginAt is recorded at login and refresh since lot 1; null = never used.
  // Only back-office accounts get an invitation; a CLUB account of a disabled
  // club could not log in anyway (the server refuses both cases too).
  const canResend =
    u.createdByAdmin &&
    !u.roles.includes('ADMIN') &&
    u.lastLoginAt === null &&
    !disabled &&
    !(u.role === 'CLUB' && u.clubDisabledAt !== null);
  const emailMatches = typedEmail.trim().toLowerCase() === u.email.toLowerCase();
  const closeDelete = () => {
    setDeleteOpen(false);
    setTypedEmail('');
    remove.reset();
  };
  const clubName = (cid: unknown) =>
    clubs.data?.find((c) => c.id === cid)?.name ?? (cid ? String(cid) : null);
  const displayBefore = (k: string): unknown =>
    k === 'clubId' ? u.clubName : current[k as keyof EditableFields];

  const review = (close: () => void) => (changes: Partial<EditableFields>) => {
    save.reset();
    setPending({ changes, close });
  };

  const profile = (
    <>
      <RecordBlock
        title="Identité et club"
        form={(close) => (
          <BlockForm user={u} onReview={review(close)} onCancel={close}>
            {(form) => (
              <SimpleGrid cols={{ base: 1, sm: 2 }}>
                <TextInput label="Prénom" withAsterisk {...form.getInputProps('firstName')} />
                <TextInput label="Nom" withAsterisk {...form.getInputProps('lastName')} />
                <Select
                  label="Club"
                  clearable
                  searchable
                  disabled={!clubs.data}
                  error={clubs.isError ? 'Impossible de charger la liste des clubs' : undefined}
                  data={(clubs.data ?? []).map((c) => ({ value: c.id, label: c.name }))}
                  {...form.getInputProps('clubId')}
                />
              </SimpleGrid>
            )}
          </BlockForm>
        )}
      >
        <FactList
          facts={[
            { label: 'Prénom', value: u.firstName },
            { label: 'Nom', value: u.lastName },
            { label: 'Club', value: u.clubName ?? 'Aucun' },
            { label: 'WDSF', value: u.wdsfMin ?? NONE },
            { label: 'Inscription', value: formatParisDay(u.createdAt) },
          ]}
        />
      </RecordBlock>
      <RecordBlock title="Email et numéro de licence">
        <SimpleGrid cols={{ base: 1, sm: 2 }}>
          <UserIdentifiers user={u} editable={!isSelf} />
        </SimpleGrid>
        {!isSelf && !storeReview && (
          <Text size="sm" c="dimmed">
            {u.licenseNumber
              ? 'Cliquez sur une valeur pour la modifier.'
              : "Cliquez sur l'email pour le modifier."}
          </Text>
        )}
      </RecordBlock>
      <RecordBlock
        title="Parcours sportif"
        canEdit={reference !== undefined}
        form={(close) => (
          <BlockForm user={u} onReview={review(close)} onCancel={close}>
            {(form) =>
              reference && (
                <SimpleGrid cols={{ base: 1, sm: 2 }}>
                  <Select
                    label="Catégorie"
                    clearable
                    data={withLegacy(reference.categories, current.category, formatDiscipline)}
                    {...form.getInputProps('category')}
                  />
                  <Select
                    label="Classe d'âge"
                    clearable
                    searchable
                    data={withLegacy(reference.ageGroups, current.ageGroup)}
                    {...form.getInputProps('ageGroup')}
                  />
                  <Select
                    label="Niveau Latines"
                    clearable
                    data={withLegacy(reference.competitionLevels, current.competitionLevelLatin)}
                    {...form.getInputProps('competitionLevelLatin')}
                  />
                  <Select
                    label="Niveau Standards"
                    clearable
                    data={withLegacy(reference.competitionLevels, current.competitionLevelStandard)}
                    {...form.getInputProps('competitionLevelStandard')}
                  />
                  <Select
                    label="Passeport Latine"
                    clearable
                    data={reference.passportLevels.map((value) => ({
                      value,
                      label: passportLabel(value),
                    }))}
                    {...form.getInputProps('passportLevelLatin')}
                  />
                  <Select
                    label="Passeport Standard"
                    clearable
                    data={reference.passportLevels.map((value) => ({
                      value,
                      label: passportLabel(value),
                    }))}
                    {...form.getInputProps('passportLevelStandard')}
                  />
                  <NumberInput
                    label="Classement national"
                    min={1}
                    max={100000}
                    allowDecimal={false}
                    {...form.getInputProps('nationalRanking')}
                  />
                </SimpleGrid>
              )
            }
          </BlockForm>
        )}
      >
        <FactList
          facts={[
            { label: 'Catégorie', value: u.category ? formatDiscipline(u.category) : NONE },
            { label: "Classe d'âge", value: u.ageGroup ?? NONE },
            { label: 'Niveau Latines', value: u.competitionLevelLatin ?? NONE },
            { label: 'Niveau Standards', value: u.competitionLevelStandard ?? NONE },
            {
              label: 'Passeport Latine',
              value: u.passportLevelLatin ? passportLabel(u.passportLevelLatin) : NONE,
            },
            {
              label: 'Passeport Standard',
              value: u.passportLevelStandard ? passportLabel(u.passportLevelStandard) : NONE,
            },
            { label: 'Classement national', value: u.nationalRanking ?? NONE },
          ]}
        />
      </RecordBlock>
    </>
  );

  const access = (
    <>
      <RecordBlock
        title="Rôles"
        canEdit={reference !== undefined}
        form={(close) => (
          <BlockForm user={u} onReview={review(close)} onCancel={close}>
            {(form) => (
              <SimpleGrid cols={{ base: 1, sm: 2 }}>
                <Select
                  label="Rôle"
                  data={(reference?.roles ?? []).map((r) => ({
                    value: r,
                    label: ROLE_LABELS[r as UserRole] ?? r,
                  }))}
                  disabled={isSelf}
                  description={isSelf ? 'Vous ne pouvez pas modifier votre propre rôle' : undefined}
                  {...form.getInputProps('role')}
                  onChange={(v) => {
                    form.setFieldValue('role', v ?? '');
                    form.setFieldValue(
                      'extraRoles',
                      form.values.extraRoles.filter((r) => r !== v),
                    );
                  }}
                />
                <Checkbox.Group
                  label="Rôles supplémentaires"
                  description="Droits cumulés avec le rôle principal"
                  {...form.getInputProps('extraRoles')}
                >
                  <Group mt="xs">
                    {(Object.keys(ROLE_LABELS) as UserRole[])
                      .filter((r) => r !== form.values.role)
                      .map((r) => (
                        <Checkbox
                          key={r}
                          value={r}
                          label={ROLE_LABELS[r]}
                          disabled={isSelf && r === 'ADMIN' && u.role !== 'ADMIN'}
                        />
                      ))}
                  </Group>
                </Checkbox.Group>
              </SimpleGrid>
            )}
          </BlockForm>
        )}
      >
        <FactList
          facts={[
            { label: 'Rôle', value: ROLE_LABELS[u.role] },
            {
              label: 'Rôles supplémentaires',
              value: u.extraRoles.map((r) => ROLE_LABELS[r]).join(', ') || 'Aucun',
            },
          ]}
        />
      </RecordBlock>
      <Card withBorder>
        <Stack gap="md" align="flex-start">
          <Title order={2} size="h4">
            {disabled ? 'Réactiver ou supprimer' : 'Désactiver ou supprimer'}
          </Title>
          {isSelf ? (
            <Text size="sm">
              Vous ne pouvez ni désactiver ni supprimer votre propre compte : un autre
              administrateur peut le faire.
            </Text>
          ) : (
            <>
              <Text size="sm">
                La désactivation coupe la connexion et se défait à tout moment. La suppression
                efface définitivement le compte et ses données personnelles (droit à l'oubli).
              </Text>
              <Group gap="xs">
                <Button variant="light" color={disabled ? 'green' : 'red'} onClick={openStatus}>
                  {disabled ? 'Réactiver' : 'Désactiver'}
                </Button>
                <Button color="red" variant="outline" onClick={openDelete}>
                  Supprimer le compte
                </Button>
              </Group>
            </>
          )}
        </Stack>
      </Card>
    </>
  );

  return (
    <Stack>
      <BackToList listPath="/users" />
      <PageHeader
        title={`${u.firstName} ${u.lastName}`}
        badges={
          <>
            <Badge variant="light">{ROLE_LABELS[u.role]}</Badge>
            {extraRoleLabels(u.extraRoles).map((l) => (
              <Badge key={l} variant="outline">
                {l}
              </Badge>
            ))}
          </>
        }
        actions={
          canResend && (
            <Button variant="light" loading={resend.isPending} onClick={() => resend.mutate()}>
              Renvoyer l'invitation
            </Button>
          )
        }
      />
      {storeReview && <StoreReviewNotice target="user" />}
      {disabled && (
        <Alert color="red" title="Compte désactivé">
          Désactivé le {formatParisDateTime(u.disabledAt)} : connexion et accès refusés. Les données
          restent intactes.
        </Alert>
      )}
      {!disabled && u.role === 'CLUB' && u.clubDisabledAt && (
        <Alert color="orange" title="Club désactivé">
          Le club de ce compte est désactivé : la connexion est refusée tant que le club n'est pas
          réactivé.
        </Alert>
      )}
      {ref.isError && (
        <Alert color="red">
          Les listes de choix n'ont pas pu être chargées : le parcours sportif et les rôles ne
          peuvent pas être modifiés pour le moment.
        </Alert>
      )}
      <Card withBorder>
        <FactList
          facts={[
            {
              label: 'Club',
              value: u.clubId ? (
                <Anchor component={Link} to={`/clubs/${u.clubId}`} fw={500}>
                  {u.clubName}
                </Anchor>
              ) : (
                (u.clubName ?? 'Aucun')
              ),
            },
            {
              label: u.licenseNumber ? `Licence n° ${u.licenseNumber}` : 'Licence',
              value: u.licenseValidUntil
                ? `Jusqu'au ${formatLicenseValidUntil(u.licenseValidUntil)}`
                : u.licenseNumber
                  ? 'Date de fin inconnue'
                  : 'Aucune licence rattachée',
            },
            {
              label: 'Danse',
              value:
                [u.category && formatDiscipline(u.category), u.ageGroup]
                  .filter(Boolean)
                  .join(', ') || NONE,
            },
            {
              label: 'Dernière connexion',
              value: u.lastLoginAt ? formatParisDateTime(u.lastLoginAt) : 'Inconnue',
            },
          ]}
        />
      </Card>
      <RecordTabs
        label="Parties de la fiche"
        tabs={[
          { value: 'profil', label: 'Profil', content: profile },
          { value: 'acces', label: 'Accès au compte', content: access },
          {
            value: 'historique',
            label: 'Historique',
            content: (
              <>
                <AdminHistory targetType="USER" id={u.id} />
                <HealthAccessHistory userId={u.id} />
              </>
            ),
          },
        ]}
      />

      <ConfirmChangesModal
        changes={
          pending && {
            before: Object.fromEntries(
              Object.keys(pending.changes).map((k) => [k, displayBefore(k)]),
            ),
            after: Object.fromEntries(
              Object.entries(pending.changes).map(([k, v]) => [
                k,
                k === 'clubId' ? clubName(v) : v,
              ]),
            ),
          }
        }
        error={save.error}
        saving={save.isPending}
        onCancel={() => setPending(null)}
        onConfirm={() => pending && save.mutate(pending)}
      />

      <Modal
        opened={statusOpen}
        onClose={() => setStatusOpen(false)}
        title={disabled ? 'Réactiver ce compte' : 'Désactiver ce compte'}
      >
        <Stack>
          <Text size="sm">
            {disabled
              ? "L'utilisateur pourra de nouveau se connecter."
              : "L'utilisateur est déconnecté immédiatement et ne peut plus se connecter. Ses données restent intactes ; la désactivation est réversible."}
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

      <Modal opened={deleteOpen} onClose={closeDelete} title="Supprimer définitivement ce compte">
        <Stack>
          <Text size="sm">
            Toutes les données de {u.firstName} {u.lastName} seront effacées : inscriptions,
            réservations, notifications, documents. Cette action est irréversible.
          </Text>
          {remove.isError && (
            <Alert color="red">
              {protectedActionError(
                remove.error,
                {
                  isStoreReview: storeReview,
                  target: 'user',
                  action: 'delete',
                },
                'Suppression impossible',
              )}
            </Alert>
          )}
          <TextInput
            label="Recopiez l'email du compte pour confirmer"
            placeholder={u.email}
            value={typedEmail}
            onChange={(e) => setTypedEmail(e.currentTarget.value)}
          />
          <Group justify="flex-end">
            <Button variant="default" onClick={closeDelete}>
              Annuler
            </Button>
            <Button
              color="red"
              disabled={!emailMatches}
              loading={remove.isPending}
              onClick={() => remove.mutate(typedEmail.trim())}
            >
              Supprimer définitivement
            </Button>
          </Group>
        </Stack>
      </Modal>

      <StoreReviewBlockedModal target="user" action={blocked} onClose={() => setBlocked(null)} />
    </Stack>
  );
}
