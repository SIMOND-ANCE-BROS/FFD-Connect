import { Alert, Button, Group, Modal, Stack, Text } from '@mantine/core';
import { apiErrorMessage } from '../lib/apiError';
import { ChangeSummary } from './ChangeSummary';

interface Props {
  /** The before and after of each changed field, null when nothing waits. */
  changes: { before: Record<string, unknown>; after: Record<string, unknown> } | null;
  /** What else the change does. */
  note?: string;
  error: unknown;
  saving: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}

/** Before → after summary shown before a record is saved. */
export function ConfirmChangesModal({ changes, note, error, saving, onCancel, onConfirm }: Props) {
  // Escape, the cross and a click outside wait too: the answer shows up here.
  const close = () => {
    if (!saving) onCancel();
  };
  return (
    <Modal opened={changes !== null} onClose={close} title="Confirmer les modifications">
      {changes && (
        <Stack>
          <ChangeSummary {...changes} />
          {note && <Text size="sm">{note}</Text>}
          {error !== null && (
            <Alert color="red">{apiErrorMessage(error, "Échec de l'enregistrement")}</Alert>
          )}
          <Group justify="flex-end">
            <Button variant="default" disabled={saving} onClick={onCancel}>
              Annuler
            </Button>
            <Button loading={saving} onClick={onConfirm}>
              Confirmer
            </Button>
          </Group>
        </Stack>
      )}
    </Modal>
  );
}
