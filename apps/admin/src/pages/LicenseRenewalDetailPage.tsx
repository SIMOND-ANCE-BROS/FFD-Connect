import {
  Alert,
  Anchor,
  Button,
  Card,
  Group,
  Loader,
  Modal,
  Radio,
  Stack,
  Table,
  Tabs,
  Text,
  Textarea,
  TextInput,
  Title,
} from '@mantine/core';
import { notifications } from '@mantine/notifications';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { Link, useLocation, useParams } from 'react-router';
import {
  adminLicenseRenewalsControllerApprove,
  adminLicenseRenewalsControllerReject,
} from '../api/generated/sdk.gen';
import type {
  AdminLicenseRenewalDetailDto,
  AdminRenewalOcrHintsDto,
} from '../api/generated/types.gen';
import {
  licenseRenewalQuery,
  licenseRenewalsQuery,
  pendingRenewalsCountQuery,
  unwrap,
} from '../api/queries';
import { EmptyState } from '../components/ListStates';
import { RenewalDocumentViewer } from '../components/RenewalDocumentViewer';
import { RequestReview } from '../components/RequestReview';
import { apiErrorMessage, isConflict } from '../lib/apiError';
import { formatLicenseValidUntil } from '../lib/licenseDate';
import {
  COMMENT_MAX_LENGTH,
  decidedByPhrase,
  DOCUMENT_LABELS,
  initialLicenseNumber,
  isLicenseNumberTaken,
  listFilter,
  readRenewalParams,
  REJECTION_REASON_LABELS,
  REJECTION_REASONS,
  type RejectionReason,
  STATUS_BADGES,
} from '../lib/licenseRenewals';
import { formatParisDateTime, formatParisDay } from '../lib/parisDate';
import { NEXT_REQUESTS_READ, useOpenNextRequest } from '../lib/useOpenNextRequest';

type Decision = 'approve' | 'reject';

const day = formatParisDay;
const dateTime = formatParisDateTime;

/** OCR readings of the medical certificate, shown as hints to check against the document (#19), never as a verdict. */
function OcrHints({ ocr }: { ocr: AdminRenewalOcrHintsDto }) {
  const lines: string[] = [];
  if (ocr.isApte !== undefined) lines.push(`Aptitude lue : ${ocr.isApte ? 'oui' : 'non'}`);
  if (ocr.date) lines.push(`Date lue : ${ocr.date}`);
  if (ocr.doctorName) lines.push(`Médecin lu : ${ocr.doctorName}`);
  return (
    <Stack gap={0}>
      <Text size="sm" c="dimmed">
        Indices lus automatiquement, à vérifier sur le document
      </Text>
      {lines.length === 0 ? (
        <Text size="sm">Rien n’a pu être lu</Text>
      ) : (
        lines.map((line) => (
          <Text key={line} size="sm">
            {line}
          </Text>
        ))
      )}
    </Stack>
  );
}

export function LicenseRenewalDetailPage() {
  const { id = '' } = useParams();
  // A new id (next request) starts afresh: never the previous person's document.
  return <RenewalReview key={id} id={id} />;
}

function RenewalReview({ id }: { id: string }) {
  const { search } = useLocation();
  const qc = useQueryClient();
  const [conflict, setConflict] = useState<string | null>(null);
  const item = useQuery(licenseRenewalQuery(id));

  const openNext = useOpenNextRequest(
    async () => {
      // Same column filters as the list the admin came from, pending ones only.
      const filters = readRenewalParams(new URLSearchParams(search)).filters;
      const page = await qc.fetchQuery(
        licenseRenewalsQuery(
          listFilter({ status: 'PENDING', page: 1, filters, sort: null }, NEXT_REQUESTS_READ),
        ),
      );
      return page.data;
    },
    (next) => `/license-renewals/${next}${search}`,
  );

  const refreshAfterDecision = () => {
    void qc.invalidateQueries({ queryKey: ['admin', 'license-renewals', 'list'] });
    void qc.invalidateQueries({ queryKey: pendingRenewalsCountQuery.queryKey });
    void qc.invalidateQueries({ queryKey: ['admin', 'audit'] });
  };

  if (item.isError) {
    return <Alert color="red">{apiErrorMessage(item.error, 'Demande introuvable.')}</Alert>;
  }
  if (!item.data) return <Loader />;
  const r = item.data;
  const pending = r.status === 'PENDING';
  const badge = STATUS_BADGES[r.status];

  return (
    <RequestReview
      listPath="/license-renewals"
      search={search}
      title={`${r.user.firstName} ${r.user.lastName}`}
      badge={badge}
      meta={
        <>
          <Text size="sm" c="dimmed">
            Renouvellement soumis le {dateTime(r.submittedAt)}
          </Text>
          <Anchor component={Link} to={`/users/${r.user.id}`} size="sm">
            Voir la fiche
          </Anchor>
        </>
      }
      document={<Documents r={r} pending={pending} />}
    >
      {conflict && <Alert color="orange">{conflict}</Alert>}
      <LicenceCheck r={r} />
      {pending ? (
        <DecisionForm
          key={r.id}
          r={r}
          onDecided={(updated) => {
            setConflict(null);
            qc.setQueryData(licenseRenewalQuery(id).queryKey, updated);
            refreshAfterDecision();
            void openNext(r);
          }}
          onConflict={(message) => {
            setConflict(message);
            refreshAfterDecision();
            void qc.invalidateQueries({ queryKey: licenseRenewalQuery(id).queryKey });
          }}
        />
      ) : (
        <Card withBorder>
          <Stack gap={4}>
            <Text size="sm">
              {`${badge.label} par ${decidedByPhrase(r)} le ${dateTime(r.reviewedAt)}`}
            </Text>
            {r.rejectionReason && (
              <Text size="sm">{`Motif : ${REJECTION_REASON_LABELS[r.rejectionReason]}`}</Text>
            )}
            {r.reviewComment && <Text size="sm">{`Commentaire : ${r.reviewComment}`}</Text>}
          </Stack>
        </Card>
      )}
      {r.history.length > 0 && (
        <Stack gap={4}>
          <Title order={2} size="h5">
            Demandes précédentes
          </Title>
          {r.history.map((h) => (
            <Text key={h.id} size="sm">
              {`${STATUS_BADGES[h.status].label} · soumise le ${day(h.submittedAt)}`}
              {h.reviewedAt ? ` · traitée le ${day(h.reviewedAt)}` : ''}
            </Text>
          ))}
        </Stack>
      )}
    </RequestReview>
  );
}

/** The documents, one tab each; an opened one stays open when switching tabs. */
function Documents({ r, pending }: { r: AdminLicenseRenewalDetailDto; pending: boolean }) {
  if (r.documents.length === 0) return <EmptyState title="Aucun document" />;
  return (
    <Card withBorder>
      <Tabs defaultValue={r.documents[0].id} key={r.id}>
        <Tabs.List aria-label="Documents">
          {r.documents.map((d) => (
            <Tabs.Tab key={d.id} value={d.id}>
              {DOCUMENT_LABELS[d.type]}
            </Tabs.Tab>
          ))}
        </Tabs.List>
        {r.documents.map((d) => (
          <Tabs.Panel key={d.id} value={d.id} pt="md">
            <Stack gap="sm">
              <Text size="sm" c="dimmed">
                Déposé le {dateTime(d.createdAt)}
              </Text>
              {d.ocr && d.type === 'MEDICAL_CERTIFICATE' && <OcrHints ocr={d.ocr} />}
              {pending ? (
                <RenewalDocumentViewer requestId={r.id} document={d} />
              ) : (
                <Text size="sm">Le document n’est plus consultable après la décision.</Text>
              )}
            </Stack>
          </Tabs.Panel>
        ))}
      </Tabs>
    </Card>
  );
}

/** What was read on the attestation, facing what the app knows of the licence. */
function LicenceCheck({ r }: { r: AdminLicenseRenewalDetailDto }) {
  const read = r.documents.find((d) => d.type === 'LICENSE_CERTIFICATE')?.ocr;
  const license = r.user.license;
  const differs = Boolean(
    license && read?.licenseNumber && read.licenseNumber.trim() !== license.number,
  );
  return (
    <Card withBorder>
      <Stack gap="xs">
        <Title order={2} size="h4">
          Licence
        </Title>
        <Table withRowBorders={false} verticalSpacing={4} horizontalSpacing={0}>
          <Table.Thead>
            <Table.Tr>
              <Table.Td />
              <Table.Th>Dans l’app</Table.Th>
              {read && <Table.Th>Lu sur l’attestation</Table.Th>}
            </Table.Tr>
          </Table.Thead>
          <Table.Tbody>
            <Table.Tr>
              <Table.Th fw={400}>Numéro</Table.Th>
              <Table.Td>{license?.number ?? '—'}</Table.Td>
              {read && <Table.Td>{read.licenseNumber ?? 'Non lu'}</Table.Td>}
            </Table.Tr>
            <Table.Tr>
              <Table.Th fw={400}>Fin de validité</Table.Th>
              <Table.Td>{license ? formatLicenseValidUntil(license.validUntil) : '—'}</Table.Td>
              {read && <Table.Td>{read.expiryDate ?? 'Non lu'}</Table.Td>}
            </Table.Tr>
          </Table.Tbody>
        </Table>
        {differs && (
          <Alert color="yellow" p="xs">
            Le numéro lu est différent de celui de l’app.
          </Alert>
        )}
        {read && (
          <Text size="sm" c="dimmed">
            Lecture automatique, à vérifier sur le document.
          </Text>
        )}
      </Stack>
    </Card>
  );
}

interface DecisionFormProps {
  r: AdminLicenseRenewalDetailDto;
  onDecided: (updated: AdminLicenseRenewalDetailDto) => void;
  onConflict: (message: string) => void;
}

function DecisionForm({ r, onDecided, onConflict }: DecisionFormProps) {
  const [licenseNumber, setLicenseNumber] = useState(() =>
    initialLicenseNumber(r.documents, r.user.license),
  );
  const [reason, setReason] = useState<RejectionReason | null>(null);
  const [comment, setComment] = useState('');
  const [refusing, setRefusing] = useState(false);
  /** A number that is new to the account, typed or read automatically: confirmed apart. */
  const [confirmNumber, setConfirmNumber] = useState(false);
  const firstReason = useRef<HTMLInputElement>(null);
  const refuseButton = useRef<HTMLButtonElement>(null);
  const number = licenseNumber.trim();
  const current = r.user.license?.number ?? null;
  // Sent only when it changes the licence: omitted, the API keeps the current
  // number (or uses the OCR reading for a new licence).
  const changesNumber = number !== '' && number !== current;
  const trimmedComment = comment.trim();

  const decide = useMutation({
    mutationFn: (decision: Decision) =>
      decision === 'approve'
        ? unwrap(
            adminLicenseRenewalsControllerApprove({
              path: { id: r.id },
              body: changesNumber ? { licenseNumber: number } : {},
            }),
          )
        : unwrap(
            adminLicenseRenewalsControllerReject({
              path: { id: r.id },
              body: {
                reason: reason as RejectionReason,
                ...(trimmedComment && { comment: trimmedComment }),
              },
            }),
          ),
    onSuccess: (updated, decision) => {
      setConfirmNumber(false);
      // Named: the next request replaces this one on the screen.
      notifications.show({
        color: 'green',
        title: decision === 'approve' ? 'Renouvellement approuvé' : 'Demande refusée',
        message: `${r.user.firstName} ${r.user.lastName}`,
      });
      onDecided(updated);
    },
    onError: (e) => {
      // A number taken by another account: the admin corrects it in place.
      if (isLicenseNumberTaken(e)) return;
      if (isConflict(e)) {
        setConfirmNumber(false);
        onConflict(apiErrorMessage(e, 'Déjà traitée'));
      }
    },
  });
  // A decision in flight (up to 2 min on a cold start) locks the form and the modal.
  const pending = decide.isPending;
  const approve = () => {
    decide.reset();
    if (changesNumber) setConfirmNumber(true);
    else decide.mutate('approve');
  };
  const showRefusal = (shown: boolean) => {
    decide.reset();
    // Rendered at once, so the focus follows to the panel that replaces this one.
    flushSync(() => setRefusing(shown));
    (shown ? firstReason : refuseButton).current?.focus();
  };
  const close = () => {
    if (!pending) setConfirmNumber(false);
  };

  const until = r.renewsUntil ? formatLicenseValidUntil(r.renewsUntil) : '—';
  const showError =
    decide.isError && (!isConflict(decide.error) || isLicenseNumberTaken(decide.error));
  const error = showError && (
    <Alert color="red">{apiErrorMessage(decide.error, 'Décision impossible.')}</Alert>
  );

  return (
    <Card withBorder>
      <Stack>
        <Title order={2} size="h4">
          {refusing ? 'Refuser la demande' : 'Votre décision'}
        </Title>
        {refusing ? (
          <>
            <Radio.Group
              label="Motif"
              value={reason}
              onChange={(v) => setReason(v as RejectionReason)}
            >
              <Stack gap={4} mt="xs">
                {REJECTION_REASONS.map((code, i) => (
                  <Radio
                    key={code}
                    value={code}
                    label={REJECTION_REASON_LABELS[code]}
                    disabled={pending}
                    ref={i === 0 ? firstReason : undefined}
                  />
                ))}
              </Stack>
            </Radio.Group>
            <Textarea
              label="Commentaire au licencié (facultatif)"
              autosize
              minRows={2}
              maxLength={COMMENT_MAX_LENGTH}
              value={comment}
              disabled={pending}
              onChange={(e) => setComment(e.currentTarget.value)}
            />
            <Alert color="yellow" p="xs">
              Ne saisissez aucun détail médical : le motif et le commentaire sont transmis au
              licencié.
            </Alert>
            {error}
            <Group>
              <Button
                color="red"
                loading={pending}
                disabled={!reason}
                onClick={() => decide.mutate('reject')}
              >
                Confirmer le refus
              </Button>
              <Button variant="default" disabled={pending} onClick={() => showRefusal(false)}>
                Annuler
              </Button>
            </Group>
          </>
        ) : (
          <>
            <TextInput
              label="Numéro de licence"
              description="Corrigez-le s’il ne correspond pas au document."
              value={licenseNumber}
              disabled={pending}
              onChange={(e) => setLicenseNumber(e.currentTarget.value)}
            />
            <Text size="sm">{`Approuver renouvelle la licence n° ${number || '—'} jusqu’au ${until}.`}</Text>
            {!confirmNumber && error}
            <Group>
              <Button
                color="green"
                loading={pending && !confirmNumber}
                disabled={!number}
                onClick={approve}
              >
                Approuver
              </Button>
              <Button
                color="red"
                variant="light"
                ref={refuseButton}
                disabled={pending}
                onClick={() => showRefusal(true)}
              >
                Refuser
              </Button>
            </Group>
          </>
        )}
      </Stack>
      <Modal
        opened={confirmNumber}
        onClose={close}
        closeOnEscape={!pending}
        closeOnClickOutside={!pending}
        withCloseButton={!pending}
        title={current ? 'Changer le numéro de licence ?' : 'Confirmer le numéro de licence ?'}
      >
        <Stack>
          <Text size="sm">{`La licence n° ${number} sera renouvelée jusqu’au ${until}.`}</Text>
          <Text size="sm" fw={500}>
            {current
              ? `Le numéro passera de ${current} à ${number}.`
              : 'Ce compte n’a pas encore de licence : vérifiez le numéro sur l’attestation.'}
          </Text>
          {error}
          <Group justify="flex-end">
            <Button variant="default" disabled={pending} onClick={close}>
              Annuler
            </Button>
            <Button loading={pending} onClick={() => decide.mutate('approve')}>
              {current ? 'Changer le numéro et approuver' : 'Confirmer et approuver'}
            </Button>
          </Group>
        </Stack>
      </Modal>
    </Card>
  );
}
