import {
  Alert,
  Anchor,
  Button,
  Card,
  Checkbox,
  Group,
  Loader,
  Radio,
  Stack,
  Text,
  Title,
} from '@mantine/core';
import { notifications } from '@mantine/notifications';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { Link, useLocation, useParams } from 'react-router';
import {
  adminLicenseClaimsControllerApprove,
  adminLicenseClaimsControllerFile,
  adminLicenseClaimsControllerReject,
} from '../api/generated/sdk.gen';
import type { AdminLicenseClaimDetailDto, LicenseClaimTargetDto } from '../api/generated/types.gen';
import { licenseClaimQuery, licenseClaimsQuery, unwrap } from '../api/queries';
import { PrivateDocumentViewer } from '../components/PrivateDocumentViewer';
import { RequestReview } from '../components/RequestReview';
import { apiErrorMessage, isConflict } from '../lib/apiError';
import {
  CLAIM_BADGES,
  CLAIM_REJECTION_LABELS,
  type ClaimRejectionReason,
  claimReviewer,
  readingSummary,
} from '../lib/licenseClaims';
import { formatLicenseValidUntil } from '../lib/licenseDate';
import { formatParisDateTime } from '../lib/parisDate';
import { NEXT_REQUESTS_READ, useOpenNextRequest } from '../lib/useOpenNextRequest';

/** Where the claimed licence stands: what the decision will change. */
function TargetLicence({ licence }: { licence: LicenseClaimTargetDto }) {
  return (
    <Stack gap={4}>
      {licence.state === 'FREE' && <Text size="sm">Aucun compte n’a jamais eu cette licence.</Text>}
      {licence.state === 'RELEASED' && (
        <Text size="sm">Cette licence était celle d’un compte supprimé depuis.</Text>
      )}
      {licence.state === 'UNKNOWN' && (
        <Text size="sm">Cette licence n’existe pas dans l’application.</Text>
      )}
      {licence.holder && (
        <Text size="sm">
          Cette licence est rattachée au compte de{' '}
          <Anchor component={Link} to={`/users/${licence.holder.id}`} size="sm">
            {licence.holder.firstName} {licence.holder.lastName}
          </Anchor>
          .
        </Text>
      )}
      {licence.clubName && <Text size="sm">Club : {licence.clubName}</Text>}
      {licence.validUntil && (
        <Text size="sm">Fin de validité : {formatLicenseValidUntil(licence.validUntil)}</Text>
      )}
    </Stack>
  );
}

export function LicenseClaimDetailPage() {
  const { id = '' } = useParams();
  // A new id (next request) starts afresh: never the previous person's document.
  return <ClaimReview key={id} id={id} />;
}

function ClaimReview({ id }: { id: string }) {
  const { search } = useLocation();
  const qc = useQueryClient();
  const item = useQuery(licenseClaimQuery(id));
  const [conflict, setConflict] = useState<string | null>(null);
  const openNext = useOpenNextRequest(
    async () => {
      const page = await qc.fetchQuery(
        licenseClaimsQuery({ status: 'PENDING', skip: 0, take: NEXT_REQUESTS_READ }),
      );
      return page.data;
    },
    (next) => `/license-claims/${next}${search}`,
  );

  if (item.isError) {
    return <Alert color="red">{apiErrorMessage(item.error, 'Demande introuvable.')}</Alert>;
  }
  if (!item.data) return <Loader />;
  const claim = item.data;
  const badge = CLAIM_BADGES[claim.status];

  return (
    <RequestReview
      listPath="/license-claims"
      search={search}
      title={`${claim.user.firstName} ${claim.user.lastName}`}
      badge={badge}
      meta={
        <>
          <Text size="sm" c="dimmed">
            Preuve de licence envoyée le {formatParisDateTime(claim.submittedAt)}
          </Text>
          <Anchor component={Link} to={`/users/${claim.user.id}`} size="sm">
            Voir la fiche
          </Anchor>
        </>
      }
      document={
        <Card withBorder>
          <Stack gap="sm">
            <Title order={2} size="h4">
              Attestation
            </Title>
            {claim.status !== 'PENDING' ? (
              <Text size="sm">L’attestation est effacée dès que la demande est traitée.</Text>
            ) : (
              <>
                <Text size="sm">
                  {readingSummary(claim)} par la lecture automatique. À vérifier sur le document.
                </Text>
                {claim.hasDocument ? (
                  <PrivateDocumentViewer
                    label="Attestation de licence"
                    load={(signal) =>
                      adminLicenseClaimsControllerFile({
                        path: { id: claim.id },
                        parseAs: 'blob',
                        cache: 'no-store',
                        signal,
                      })
                    }
                  />
                ) : (
                  <Text size="sm" c="dimmed">
                    Le fichier n’est pas disponible.
                  </Text>
                )}
              </>
            )}
          </Stack>
        </Card>
      }
    >
      {conflict && <Alert color="orange">{conflict}</Alert>}
      <Card withBorder>
        <Stack gap="xs">
          <Title order={2} size="h4">
            Licence demandée : {claim.licenseNumber}
          </Title>
          {claim.licence && <TargetLicence licence={claim.licence} />}
        </Stack>
      </Card>
      {claim.status === 'PENDING' ? (
        <DecisionForm
          key={claim.id}
          claim={claim}
          onDecided={() => {
            setConflict(null);
            void openNext(claim);
          }}
          onConflict={(message) => {
            // Decided meanwhile, or the licence changed hands: show what is true now.
            setConflict(message);
            void qc.invalidateQueries({ queryKey: licenseClaimQuery(id).queryKey });
            void qc.invalidateQueries({ queryKey: ['admin', 'license-claims', 'list'] });
            void qc.invalidateQueries({ queryKey: ['admin', 'license-claims', 'pending-count'] });
          }}
        />
      ) : (
        (claim.reviewedAt || claim.rejectionReason) && (
          <Card withBorder>
            <Stack gap={4}>
              {claim.reviewedAt && (
                <Text size="sm">
                  {`${badge.label} le ${formatParisDateTime(claim.reviewedAt)}. Traitée par : ${claimReviewer(claim)}.`}
                </Text>
              )}
              {claim.rejectionReason && (
                <Text size="sm">Motif : {CLAIM_REJECTION_LABELS[claim.rejectionReason]}</Text>
              )}
            </Stack>
          </Card>
        )
      )}
    </RequestReview>
  );
}

function DecisionForm({
  claim,
  onDecided,
  onConflict,
}: {
  claim: AdminLicenseClaimDetailDto;
  onDecided: () => void;
  onConflict: (message: string) => void;
}) {
  const qc = useQueryClient();
  const [takeOver, setTakeOver] = useState(false);
  const [reason, setReason] = useState<ClaimRejectionReason | null>(null);
  const [refusing, setRefusing] = useState(false);
  const firstReason = useRef<HTMLInputElement>(null);
  const refuseButton = useRef<HTMLButtonElement>(null);
  const holder = claim.licence?.holder ?? null;

  const decide = useMutation({
    mutationFn: (decision: 'approve' | ClaimRejectionReason) =>
      unwrap(
        decision === 'approve'
          ? adminLicenseClaimsControllerApprove({ path: { id: claim.id }, body: { takeOver } })
          : adminLicenseClaimsControllerReject({
              path: { id: claim.id },
              body: { reason: decision },
            }),
      ),
    onSuccess: (updated) => {
      notifications.show({
        color: 'green',
        title: updated.status === 'APPROVED' ? 'Licence rattachée' : 'Demande refusée',
        // Named: the next request replaces this one on the screen.
        message: `${claim.user.firstName} ${claim.user.lastName}`,
      });
      qc.setQueryData(licenseClaimQuery(claim.id).queryKey, updated);
      void qc.invalidateQueries({ queryKey: ['admin', 'license-claims', 'list'] });
      void qc.invalidateQueries({ queryKey: ['admin', 'license-claims', 'pending-count'] });
      void qc.invalidateQueries({ queryKey: ['admin', 'audit'] });
      void qc.invalidateQueries({ queryKey: ['admin', 'users'] });
      onDecided();
    },
    onError: (e) => {
      if (isConflict(e)) onConflict(apiErrorMessage(e, 'Déjà traitée'));
    },
  });

  const showRefusal = (shown: boolean) => {
    decide.reset();
    // Rendered at once, so the focus follows to the panel that replaces this one.
    flushSync(() => setRefusing(shown));
    (shown ? firstReason : refuseButton).current?.focus();
  };
  const error = decide.isError && !isConflict(decide.error) && (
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
              description="Montré au licencié, qui pourra envoyer une autre attestation."
              value={reason}
              onChange={(v) => setReason(v as ClaimRejectionReason)}
            >
              <Stack gap={4} mt="xs">
                {Object.entries(CLAIM_REJECTION_LABELS).map(([code, label], i) => (
                  <Radio
                    key={code}
                    value={code}
                    label={label}
                    disabled={decide.isPending}
                    ref={i === 0 ? firstReason : undefined}
                  />
                ))}
              </Stack>
            </Radio.Group>
            {error}
            <Group>
              <Button
                color="red"
                loading={decide.isPending}
                disabled={!reason}
                onClick={() => reason && decide.mutate(reason)}
              >
                Confirmer le refus
              </Button>
              <Button
                variant="default"
                disabled={decide.isPending}
                onClick={() => showRefusal(false)}
              >
                Annuler
              </Button>
            </Group>
          </>
        ) : (
          <>
            <Text size="sm">
              Accepter rattache la licence {claim.licenseNumber} au compte de {claim.user.firstName}{' '}
              {claim.user.lastName}.
            </Text>
            {holder && (
              <Checkbox
                label={`Retirer cette licence à ${holder.firstName} ${holder.lastName}`}
                description="Ses QR codes et son pass Wallet ne seront plus valables. Cette personne sera prévenue."
                checked={takeOver}
                disabled={decide.isPending}
                onChange={(e) => setTakeOver(e.currentTarget.checked)}
              />
            )}
            {error}
            <Group>
              <Button
                color="green"
                loading={decide.isPending}
                disabled={holder !== null && !takeOver}
                onClick={() => decide.mutate('approve')}
              >
                Accepter
              </Button>
              <Button
                color="red"
                variant="light"
                ref={refuseButton}
                disabled={decide.isPending}
                onClick={() => showRefusal(true)}
              >
                Refuser
              </Button>
            </Group>
          </>
        )}
      </Stack>
    </Card>
  );
}
