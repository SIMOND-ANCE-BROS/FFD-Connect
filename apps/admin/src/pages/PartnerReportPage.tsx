import {
  Alert,
  Anchor,
  Button,
  Card,
  Group,
  Loader,
  Paper,
  Stack,
  Text,
  Title,
} from '@mantine/core';
import { notifications } from '@mantine/notifications';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useLocation, useParams } from 'react-router';
import {
  adminPartnerSearchControllerDismiss,
  adminPartnerSearchControllerLiftSuspension,
  adminPartnerSearchControllerRejectPhoto,
  adminPartnerSearchControllerSuspend,
} from '../api/generated/sdk.gen';
import type { AdminPartnerReportDetailDto } from '../api/generated/types.gen';
import { partnerReportQuery, unwrap } from '../api/queries';
import { PartnerPhoto } from '../components/PartnerPhotoCard';
import { RequestReview } from '../components/RequestReview';
import { apiErrorMessage } from '../lib/apiError';
import { formatParisDateTime } from '../lib/parisDate';
import { REPORT_BADGES, REPORT_REASON_LABELS } from '../lib/partnerSearch';

const DONE = {
  dismiss: 'Signalement classé sans suite',
  suspend: 'Accès suspendu',
  lift: 'Accès rendu',
  photo: 'Photo retirée',
} as const;

type Decision = { kind: 'dismiss' | 'suspend' | 'lift' } | { kind: 'photo'; photoId: string };

export function PartnerReportPage() {
  const { id = '' } = useParams();
  return <ReportReview key={id} id={id} />;
}

function ReportReview({ id }: { id: string }) {
  const { search } = useLocation();
  const item = useQuery(partnerReportQuery(id));
  if (item.isError) {
    return <Alert color="red">{apiErrorMessage(item.error, 'Signalement introuvable.')}</Alert>;
  }
  if (!item.data) return <Loader />;
  return <Review report={item.data} search={search} />;
}

function Review({ report, search }: { report: AdminPartnerReportDetailDto; search: string }) {
  const qc = useQueryClient();
  const name = `${report.reported.firstName} ${report.reported.lastName}`;
  const decide = useMutation({
    mutationFn: (decision: Decision) => {
      const path = { path: { id: report.id } };
      switch (decision.kind) {
        case 'dismiss':
          return unwrap(adminPartnerSearchControllerDismiss(path));
        case 'suspend':
          return unwrap(adminPartnerSearchControllerSuspend(path));
        case 'lift':
          return unwrap(adminPartnerSearchControllerLiftSuspension(path));
        case 'photo':
          return unwrap(
            adminPartnerSearchControllerRejectPhoto({ path: { id: decision.photoId } }),
          );
      }
    },
    onSuccess: (_, decision) =>
      notifications.show({ color: 'green', title: DONE[decision.kind], message: name }),
    // Whatever the answer (409 included): show what is true now.
    onSettled: () => {
      void qc.invalidateQueries({ queryKey: ['admin', 'partner-search'] });
      void qc.invalidateQueries({ queryKey: ['admin', 'audit'] });
    },
  });
  const button = (kind: 'dismiss' | 'suspend' | 'lift', label: string, color?: string) => (
    <Button
      variant={kind === 'suspend' ? 'filled' : 'default'}
      color={color}
      loading={decide.isPending && decide.variables.kind === kind}
      disabled={decide.isPending}
      onClick={() => decide.mutate({ kind })}
    >
      {label}
    </Button>
  );

  return (
    <RequestReview
      listPath="/partner-search"
      search={search || '?tab=reports'}
      title={name}
      badge={REPORT_BADGES[report.status]}
      meta={
        <>
          <Text size="sm" c="dimmed">
            Signalement du {formatParisDateTime(report.createdAt)}
          </Text>
          <Anchor component={Link} to={`/users/${report.reported.id}`} size="sm">
            Voir la fiche
          </Anchor>
        </>
      }
      document={
        <Stack>
          <Messages report={report} name={name} />
          <Card withBorder>
            <Stack gap="sm">
              <Title order={2} size="h4">
                Profil actuel
              </Title>
              <Text size="sm">{report.about ?? 'Pas de texte de présentation.'}</Text>
              {report.photoIds.length === 0 && <Text size="sm">Aucune photo visible.</Text>}
              {report.photoIds.map((photoId, i) => (
                <Stack key={photoId} gap="xs" align="flex-start">
                  <PartnerPhoto id={photoId} label={`Photo ${i + 1} de ${name}`} />
                  <Button
                    size="xs"
                    variant="light"
                    color="red"
                    disabled={decide.isPending}
                    onClick={() => decide.mutate({ kind: 'photo', photoId })}
                  >
                    {`Retirer la photo ${i + 1}`}
                  </Button>
                </Stack>
              ))}
            </Stack>
          </Card>
        </Stack>
      }
    >
      <Card withBorder>
        <Stack gap="xs">
          <Title order={2} size="h4">
            {REPORT_REASON_LABELS[report.reason]}
          </Title>
          <Text size="sm">{report.comment ?? 'Pas de commentaire.'}</Text>
          <Text size="sm" c="dimmed">
            Signalé par{' '}
            {report.reporter ? (
              <Anchor component={Link} to={`/users/${report.reporter.id}`} size="sm">
                {report.reporter.firstName} {report.reporter.lastName}
              </Anchor>
            ) : (
              'un compte supprimé'
            )}
            . La personne signalée n’en est pas informée.
          </Text>
        </Stack>
      </Card>
      <Card withBorder>
        <Stack gap="sm">
          <Title order={2} size="h4">
            Décision
          </Title>
          {decide.isError && (
            <Alert color="red">{apiErrorMessage(decide.error, 'Décision impossible.')}</Alert>
          )}
          {report.status === 'OPEN' ? (
            <>
              <Text size="sm">
                Suspendre ferme ses discussions et lui retire la recherche de partenaire. Le reste
                de l’application ne change pas.
              </Text>
              <Group gap="xs">
                {button('suspend', 'Suspendre l’accès', 'red')}
                {button('dismiss', 'Classer sans suite')}
              </Group>
            </>
          ) : (
            <>
              <Text size="sm">
                {`${REPORT_BADGES[report.status].label}, décidé le ${formatParisDateTime(report.reviewedAt)}.`}
              </Text>
              {report.suspended ? (
                <Group>{button('lift', 'Rendre l’accès')}</Group>
              ) : (
                report.status === 'SUSPENDED' && <Text size="sm">L’accès a été rendu depuis.</Text>
              )}
            </>
          )}
        </Stack>
      </Card>
    </RequestReview>
  );
}

/** Copied when the report was sent: the conversation itself is never read. */
function Messages({ report, name }: { report: AdminPartnerReportDetailDto; name: string }) {
  return (
    <Card withBorder>
      <Stack gap="sm">
        <Title order={2} size="h4">
          Derniers messages
        </Title>
        {report.messages.length === 0 ? (
          <Text size="sm">Aucun message échangé au moment du signalement.</Text>
        ) : (
          <Stack component="ol" gap="xs" m={0} p={0} style={{ listStyle: 'none' }}>
            {report.messages.map((message, i) => (
              <Paper
                key={i}
                component="li"
                withBorder
                p="xs"
                maw="85%"
                style={{
                  alignSelf: message.fromReporter ? 'flex-end' : 'flex-start',
                  overflowWrap: 'anywhere',
                }}
              >
                <Text size="xs" c="dimmed">
                  {`${message.fromReporter ? 'La personne qui signale' : name}, ${formatParisDateTime(message.createdAt)}`}
                </Text>
                <Text size="sm" style={{ whiteSpace: 'pre-wrap' }}>
                  {message.body}
                </Text>
              </Paper>
            ))}
          </Stack>
        )}
      </Stack>
    </Card>
  );
}
