import { Button, Card, Group, Stack, Title } from '@mantine/core';
import { type ReactNode, useEffect, useId, useRef, useState } from 'react';

export interface Fact {
  label: string;
  value: ReactNode;
}

/** Label and value pairs of a record, in as many columns as fit. */
export function FactList({ facts }: { facts: Fact[] }) {
  return (
    <dl className="app-facts">
      {facts.map((fact) => (
        <div key={fact.label}>
          <dt>{fact.label}</dt>
          <dd>{fact.value}</dd>
        </div>
      ))}
    </dl>
  );
}

interface Props {
  title: string;
  /** What the block shows outside of editing. */
  children: ReactNode;
  /**
   * The form that replaces it, mounted at each « Modifier » so that it always
   * starts from the current values. `close` goes back to reading.
   */
  form?: (close: () => void) => ReactNode;
  /** False while the choices the form offers are not loaded. */
  canEdit?: boolean;
}

/** A part of a record (#1420): read first, edited on its own with « Modifier ». */
export function RecordBlock({ title, children, form, canEdit = true }: Props) {
  const titleId = useId();
  const [editing, setEditing] = useState(false);
  const editRef = useRef<HTMLButtonElement>(null);
  const formRef = useRef<HTMLDivElement>(null);
  // The focus follows the switch instead of falling back to <body>.
  const switched = useRef(false);

  useEffect(() => {
    if (!switched.current) return;
    switched.current = false;
    if (editing) formRef.current?.querySelector<HTMLElement>('input:enabled')?.focus();
    else editRef.current?.focus();
  }, [editing]);

  const show = (next: boolean) => {
    switched.current = true;
    setEditing(next);
  };

  return (
    <Card withBorder component="section" aria-labelledby={titleId}>
      <Stack gap="md">
        <Group justify="space-between" wrap="nowrap" mih={36}>
          <Title order={2} size="h4" id={titleId} miw={0}>
            {title}
          </Title>
          {form && !editing && (
            <Button
              ref={editRef}
              variant="light"
              size="sm"
              flex="none"
              disabled={!canEdit}
              aria-label={`Modifier : ${title}`}
              onClick={() => show(true)}
            >
              Modifier
            </Button>
          )}
        </Group>
        {form && editing ? <div ref={formRef}>{form(() => show(false))}</div> : children}
      </Stack>
    </Card>
  );
}

/** « Annuler » and « Enregistrer » at the end of a block's form. */
export function BlockFormActions({
  onCancel,
  disabled,
  loading,
}: {
  onCancel: () => void;
  disabled?: boolean;
  loading?: boolean;
}) {
  return (
    <Group gap="xs">
      <Button type="submit" disabled={disabled} loading={loading}>
        Enregistrer
      </Button>
      <Button variant="default" disabled={loading} onClick={onCancel}>
        Annuler
      </Button>
    </Group>
  );
}
