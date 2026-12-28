import { Alert, Anchor, Button, Card, Group, Stack, Text } from '@mantine/core';
import { notifications } from '@mantine/notifications';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router';
import {
  adminPartnerSearchControllerApprovePhoto,
  adminPartnerSearchControllerPhotoFile,
  adminPartnerSearchControllerRejectPhoto,
} from '../api/generated/sdk.gen';
import type { AdminPartnerPhotoDto } from '../api/generated/types.gen';
import { unwrap } from '../api/queries';
import { apiErrorMessage } from '../lib/apiError';
import { formatParisDateTime } from '../lib/parisDate';
import { PrivateDocumentViewer } from './PrivateDocumentViewer';

/** The photo itself, from the private storage (each opening is audited). */
export function PartnerPhoto({ id, label }: { id: string; label: string }) {
  return (
    <PrivateDocumentViewer
      label={label}
      openLabel="Afficher la photo"
      load={(signal) =>
        adminPartnerSearchControllerPhotoFile({
          path: { id },
          parseAs: 'blob',
          cache: 'no-store',
          signal,
        })
      }
    />
  );
}

/** One photo to decide on (#8): nobody else sees it before a yes. */
export function PartnerPhotoCard({ photo }: { photo: AdminPartnerPhotoDto }) {
  const qc = useQueryClient();
  const name = `${photo.user.firstName} ${photo.user.lastName}`;
  const decide = useMutation({
    mutationFn: (decision: 'approve' | 'reject') =>
      unwrap(
        decision === 'approve'
          ? adminPartnerSearchControllerApprovePhoto({ path: { id: photo.id } })
          : adminPartnerSearchControllerRejectPhoto({ path: { id: photo.id } }),
      ),
    onSuccess: (_, decision) => {
      notifications.show({
        color: 'green',
        title: decision === 'approve' ? 'Photo acceptée' : 'Photo refusée et effacée',
        message: name,
      });
    },
    // Decided meanwhile by somebody else (409): the list says what is left.
    onSettled: () => {
      void qc.invalidateQueries({ queryKey: ['admin', 'partner-search'] });
      void qc.invalidateQueries({ queryKey: ['admin', 'audit'] });
    },
  });

  return (
    <Card withBorder component="article" aria-label={`Photo de ${name}`}>
      <Stack gap="sm">
        <div>
          <Anchor component={Link} to={`/users/${photo.user.id}`} fw={600}>
            {name}
          </Anchor>
          <Text size="sm" c="dimmed">
            Envoyée le {formatParisDateTime(photo.createdAt)}
          </Text>
        </div>
        <PartnerPhoto id={photo.id} label={`Photo de ${name}`} />
        {decide.isError && (
          <Alert color="red">{apiErrorMessage(decide.error, 'Décision impossible.')}</Alert>
        )}
        <Group gap="xs">
          <Button
            loading={decide.isPending && decide.variables === 'approve'}
            disabled={decide.isPending}
            onClick={() => decide.mutate('approve')}
          >
            Accepter
          </Button>
          <Button
            variant="light"
            color="red"
            loading={decide.isPending && decide.variables === 'reject'}
            disabled={decide.isPending}
            onClick={() => decide.mutate('reject')}
          >
            Refuser
          </Button>
        </Group>
      </Stack>
    </Card>
  );
}
