import {
  Alert,
  Anchor,
  Badge,
  Button,
  Card,
  Checkbox,
  Group,
  Loader,
  Radio,
  SimpleGrid,
  Stack,
  Text,
  Title,
} from '@mantine/core';
import { notifications } from '@mantine/notifications';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Link, useLocation, useParams } from 'react-router';
import {
  adminLicenseClaimsControllerApprove,
  adminLicenseClaimsControllerFile,
  adminLicenseClaimsControllerReject,
} from '../api/generated/sdk.gen';
import type { AdminLicenseClaimDetailDto, LicenseClaimTargetDto } from '../api/generated/types.gen';
import { licenseClaimQuery, unwrap } from '../api/queries';
import { BackToList } from '../components/BackToList';
import { PageHeader } from '../components/PageHeader';
import { PrivateDocumentViewer } from '../components/PrivateDocumentViewer';
import { apiErrorMessage } from '../lib/apiError';
import {
  CLAIM_BADGES,
  CLAIM_REJECTION_LABELS,
  type ClaimRejectionReason,
  claimReviewer,
  readingSummary,
} from '../lib/licenseClaims';
import { formatLicenseValidUntil } from '../lib/licenseDate';
import { formatParisDateTime } from '../lib/parisDate';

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
  const { search } = useLocation();
  const item = useQuery(licenseClaimQuery(id));

  if (item.isError) {
    return <Alert color="red">{apiErrorMessage(item.error, 'Demande introuvable.')}</Alert>;
  }
  if (!item.data) return <Loader />;
  const claim = item.data;
  const badge = CLAIM_BADGES[claim.status];

  return (
    <Stack>
      <BackToList listPath="/license-claims" search={search} />
      <Group justify="space-between">
        <PageHeader title={`${claim.user.firstName} ${claim.user.lastName}`} />
        <Badge size="lg" variant="light" color={badge.color}>
          {badge.label}
        </Badge>
      </Group>
      <Group gap="md">
        <Anchor component={Link} to={`/users/${claim.user.id}`}>
          Voir la fiche
        </Anchor>
        <Text size="sm" c="dimmed">
          Envoyée le {formatParisDateTime(claim.submittedAt)}
        </Text>
      </Group>
      <Card withBorder>
        <Stack gap="xs">
          <Title order={2} size="h4">
            Licence demandée : {claim.licenseNumber}
          </Title>
          {claim.licence && <TargetLicence licence={claim.licence} />}
        </Stack>
      </Card>
      {claim.status === 'PENDING' ? (
        <>
          <Card withBorder>
            <Stack gap="xs">
              <Title order={2} size="h4">
                Attestation
              </Title>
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
            </Stack>
          </Card>
          <DecisionForm key={claim.id} claim={claim} />
        </>
      ) : (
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
            <Text size="sm" c="dimmed">
              L’attestation est effacée dès que la demande est traitée.
            </Text>
          </Stack>
        </Card>
      )}
    </Stack>
  );
}

function DecisionForm({ claim }: { claim: AdminLicenseClaimDetailDto }) {
  const qc = useQueryClient();
  const [takeOver, setTakeOver] = useState(false);
  const [reason, setReason] = useState<ClaimRejectionReason | null>(null);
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
        message: updated.status === 'APPROVED' ? 'Licence rattachée' : 'Demande refusée',
      });
      qc.setQueryData(licenseClaimQuery(claim.id).queryKey, updated);
      void qc.invalidateQueries({ queryKey: ['admin', 'license-claims', 'list'] });
      void qc.invalidateQueries({ queryKey: ['admin', 'license-claims', 'pending-count'] });
      void qc.invalidateQueries({ queryKey: ['admin', 'audit'] });
      void qc.invalidateQueries({ queryKey: ['admin', 'users'] });
    },
  });

  return (
    <Stack>
      {decide.isError && (
        <Alert color="red">{apiErrorMessage(decide.error, 'Décision impossible.')}</Alert>
      )}
      <SimpleGrid cols={{ base: 1, md: 2 }}>
        <Card withBorder>
          <Stack>
            <Title order={2} size="h4">
              Accepter
            </Title>
            <Text size="sm">
              La licence {claim.licenseNumber} sera rattachée au compte de {claim.user.firstName}{' '}
              {claim.user.lastName}.
            </Text>
            {holder && (
              <Checkbox
                label={`Retirer cette licence à ${holder.firstName} ${holder.lastName}`}
                description="Ses QR codes et son pass Wallet ne seront plus valables. Cette personne sera prévenue."
                checked={takeOver}
                onChange={(e) => setTakeOver(e.currentTarget.checked)}
              />
            )}
            <Group justify="flex-end">
              <Button
                color="green"
                loading={decide.isPending && decide.variables === 'approve'}
                disabled={decide.isPending || (holder !== null && !takeOver)}
                onClick={() => decide.mutate('approve')}
              >
                Accepter
              </Button>
            </Group>
          </Stack>
        </Card>
        <Card withBorder>
          <Stack>
            <Title order={2} size="h4">
              Refuser
            </Title>
            <Radio.Group
              label="Motif"
              description="Montré au licencié, qui pourra envoyer une autre attestation."
              value={reason}
              onChange={(v) => setReason(v as ClaimRejectionReason)}
            >
              <Stack gap={4} mt="xs">
                {Object.entries(CLAIM_REJECTION_LABELS).map(([code, label]) => (
                  <Radio key={code} value={code} label={label} />
                ))}
              </Stack>
            </Radio.Group>
            <Group justify="flex-end">
              <Button
                color="red"
                variant="light"
                loading={decide.isPending && decide.variables !== 'approve'}
                disabled={decide.isPending || !reason}
                onClick={() => reason && decide.mutate(reason)}
              >
                Refuser
              </Button>
            </Group>
          </Stack>
        </Card>
      </SimpleGrid>
    </Stack>
  );
}
