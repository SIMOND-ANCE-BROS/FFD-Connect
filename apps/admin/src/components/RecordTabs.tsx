import { Stack, Tabs } from '@mantine/core';
import { type ReactNode, useState } from 'react';
import { useSearchParams } from 'react-router';

export interface RecordTab {
  value: string;
  label: string;
  content: ReactNode;
}

const PARAM = 'onglet';

/**
 * Parts of a record page (#1420), the open one kept in the URL (`?onglet=`).
 * A part is mounted, and its data read, the first time it is opened; it then
 * stays mounted, so that switching parts never drops what is being typed.
 */
export function RecordTabs({ label, tabs }: { label: string; tabs: RecordTab[] }) {
  const [params, setParams] = useSearchParams();
  const asked = params.get(PARAM);
  const current = tabs.some((t) => t.value === asked) ? asked : tabs[0].value;
  const [opened, setOpened] = useState<string[]>([]);

  const open = (value: string | null) => {
    if (current) setOpened((previous) => [...new Set([...previous, current])]);
    setParams(
      (previous) => {
        const next = new URLSearchParams(previous);
        if (!value || value === tabs[0].value) next.delete(PARAM);
        else next.set(PARAM, value);
        return next;
      },
      { replace: true },
    );
  };

  return (
    <Tabs value={current} onChange={open}>
      <Tabs.List aria-label={label} mb="lg">
        {tabs.map((t) => (
          <Tabs.Tab key={t.value} value={t.value}>
            {t.label}
          </Tabs.Tab>
        ))}
      </Tabs.List>
      {tabs.map((t) => (
        <Tabs.Panel key={t.value} value={t.value}>
          {(t.value === current || opened.includes(t.value)) && <Stack gap="lg">{t.content}</Stack>}
        </Tabs.Panel>
      ))}
    </Tabs>
  );
}
