import {
  Alert,
  Button,
  Card,
  Group,
  Modal,
  Select,
  Stack,
  Text,
  Textarea,
  TextInput,
  Title,
} from '@mantine/core';
import { notifications } from '@mantine/notifications';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { adminAnnouncementsControllerSend } from '../api/generated/sdk.gen';
import {
  announcementAudienceQuery,
  clubOptionsQuery,
  committeesQuery,
  competitionsQuery,
  disciplineCatalogQuery,
  unwrap,
} from '../api/queries';
import { apiErrorMessage } from '../lib/apiError';
import { formatParisDay } from '../lib/parisDate';

/** Same limits as the API (SendAnnouncementDto). */
const TITLE_MAX = 65;
const BODY_MAX = 500;
const COMPETITIONS_TAKE = 100;

const EMPTY = {
  title: '',
  body: '',
  disciplineCode: null as string | null,
  clubId: null as string | null,
  committeeId: null as string | null,
  competitionId: null as string | null,
};

const accounts = (n: number) => `${n} compte${n > 1 ? 's' : ''}`;

/** Composes an announcement, shows how many accounts it reaches, then sends it (#648). */
export function AnnouncementForm() {
  const qc = useQueryClient();
  const [values, setValues] = useState(EMPTY);
  // Sent with the announcement: the API refuses the same id twice, so a retry
  // after a lost answer cannot notify everyone again.
  const [id, setId] = useState(() => crypto.randomUUID());
  const [confirming, setConfirming] = useState(false);
  const set = (patch: Partial<typeof EMPTY>) => setValues((v) => ({ ...v, ...patch }));

  const audience = {
    ...(values.disciplineCode ? { disciplineCode: values.disciplineCode } : {}),
    ...(values.clubId ? { clubId: values.clubId } : {}),
    ...(values.committeeId ? { committeeId: values.committeeId } : {}),
  };
  const count = useQuery(announcementAudienceQuery(audience));
  const catalog = useQuery(disciplineCatalogQuery);
  const clubs = useQuery(clubOptionsQuery());
  const committees = useQuery(committeesQuery);
  const competitions = useQuery(competitionsQuery({ skip: 0, take: COMPETITIONS_TAKE }));

  const title = values.title.trim();
  const body = values.body.trim();
  const recipients = count.data?.recipientCount;

  const send = useMutation({
    mutationFn: () =>
      unwrap(
        adminAnnouncementsControllerSend({
          body: {
            id,
            title,
            body,
            ...audience,
            ...(values.competitionId ? { competitionId: values.competitionId } : {}),
          },
        }),
      ),
    onSuccess: (sent) => {
      setConfirming(false);
      setValues(EMPTY);
      setId(crypto.randomUUID());
      void qc.invalidateQueries({ queryKey: ['admin', 'announcements'] });
      void qc.invalidateQueries({ queryKey: ['admin', 'audit'] });
      notifications.show({
        color: 'green',
        message: `Annonce envoyée à ${accounts(sent.recipientCount)}`,
      });
    },
  });

  const disciplines = (catalog.data?.domains ?? [])
    .map((domain) => ({
      group: domain.label,
      items: domain.disciplines
        .filter((d) => d.active)
        .map((d) => ({ value: d.code, label: d.label })),
    }))
    .filter((group) => group.items.length > 0);
  const upcoming = (competitions.data?.rows ?? [])
    .filter((c) => c.status === 'UPCOMING' || c.status === 'LIVE')
    .map((c) => ({ value: c.id, label: `${c.title} (${formatParisDay(c.date)})` }));

  return (
    <Card withBorder>
      <Stack gap="sm">
        <Title order={2} size="h4">
          Nouvelle annonce
        </Title>
        <TextInput
          label="Titre"
          required
          maxLength={TITLE_MAX}
          value={values.title}
          onChange={(e) => set({ title: e.currentTarget.value })}
          description={`${values.title.length} / ${TITLE_MAX} caractères`}
        />
        <Textarea
          label="Message"
          required
          autosize
          minRows={3}
          maxLength={BODY_MAX}
          value={values.body}
          onChange={(e) => set({ body: e.currentTarget.value })}
          description={`${values.body.length} / ${BODY_MAX} caractères. Les téléphones n'affichent que le début sur l'écran verrouillé.`}
        />
        <Group grow align="flex-start" preventGrowOverflow={false}>
          <Select
            label="Discipline"
            placeholder="Toutes"
            data={disciplines}
            value={values.disciplineCode}
            onChange={(disciplineCode) => set({ disciplineCode })}
            searchable
            clearable
          />
          <Select
            label="Comité"
            placeholder="Tous"
            data={(committees.data?.committees ?? []).map((c) => ({ value: c.id, label: c.name }))}
            value={values.committeeId}
            onChange={(committeeId) => set({ committeeId })}
            searchable
            clearable
          />
          <Select
            label="Club"
            placeholder="Tous"
            data={(clubs.data ?? []).map((c) => ({ value: c.id, label: c.name }))}
            value={values.clubId}
            onChange={(clubId) => set({ clubId })}
            searchable
            clearable
          />
          <Select
            label="Compétition à ouvrir"
            placeholder="Aucune"
            data={upcoming}
            value={values.competitionId}
            onChange={(competitionId) => set({ competitionId })}
            searchable
            clearable
          />
        </Group>
        {count.isError ? (
          <Alert color="red">
            {apiErrorMessage(count.error, 'Impossible de compter les destinataires.')}
          </Alert>
        ) : (
          <Text size="sm" aria-live="polite">
            {recipients === undefined
              ? 'Calcul du nombre de destinataires…'
              : recipients === 0
                ? 'Aucun compte ne correspond à cette cible.'
                : `Destinataires : ${accounts(recipients)}`}
          </Text>
        )}
        <Group>
          <Button
            disabled={!title || !body || !recipients}
            onClick={() => {
              send.reset();
              setConfirming(true);
            }}
          >
            Vérifier et envoyer
          </Button>
        </Group>
      </Stack>
      <Modal
        opened={confirming}
        onClose={() => setConfirming(false)}
        title="Envoyer cette annonce ?"
      >
        <Stack>
          <Card withBorder>
            <Text fw={600}>{title}</Text>
            <Text size="sm" style={{ whiteSpace: 'pre-wrap' }}>
              {body}
            </Text>
          </Card>
          <Text size="sm">
            {accounts(recipients ?? 0)} la recevront dans l'app et, si les notifications sont
            activées, sur leur téléphone. Un envoi ne peut pas être annulé.
          </Text>
          {send.isError && (
            <Alert color="red">{apiErrorMessage(send.error, "Échec de l'envoi")}</Alert>
          )}
          <Group justify="flex-end">
            <Button variant="default" onClick={() => setConfirming(false)}>
              Annuler
            </Button>
            <Button loading={send.isPending} onClick={() => send.mutate()}>
              Envoyer
            </Button>
          </Group>
        </Stack>
      </Modal>
    </Card>
  );
}
