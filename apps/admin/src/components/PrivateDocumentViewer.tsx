import { Alert, Box, Button, Stack } from '@mantine/core';
import { useEffect, useRef, useState } from 'react';
import { apiErrorMessage } from '../lib/apiError';

interface Props {
  label: string;
  /** Authenticated, uncached read of the file (`parseAs: 'blob'`). */
  load: (signal: AbortSignal) => Promise<{ data?: unknown; error?: unknown }>;
  /** Button that opens it. */
  openLabel?: string;
}

type Loaded = { url: string; isPdf: boolean };

/**
 * The only types the API serves for a document. A blob: URL runs in
 * the back-office origin and the API's own CSP sandbox header does not follow
 * the bytes into it: anything else (HTML, SVG, untyped) is never rendered.
 */
const RENDERABLE_TYPES = new Set(['image/jpeg', 'image/png', 'application/pdf']);

const isGone = (body: unknown): boolean =>
  typeof body === 'object' &&
  body !== null &&
  (body as { statusCode?: unknown }).statusCode === 410;

/**
 * A licensee's private document (renewal #267, licence attestation #987,
 * partner search photo #8):
 * loaded ONLY on click, through the authenticated client, never cached; shown
 * from an object URL that is revoked when the page is left. Each opening is
 * audited server-side.
 */
export function PrivateDocumentViewer({ label, load, openLabel = 'Afficher le document' }: Props) {
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  // Leaving mid-fetch (up to 2 min on a cold start) aborts the request and
  // must never leave an object URL behind.
  const inFlight = useRef<AbortController | null>(null);
  useEffect(() => () => inFlight.current?.abort(), []);

  useEffect(
    () => () => {
      if (loaded) URL.revokeObjectURL(loaded.url);
    },
    [loaded],
  );

  const open = async () => {
    const controller = new AbortController();
    inFlight.current = controller;
    setLoading(true);
    setError(null);
    const { data, error: body } = await load(controller.signal).catch((e: unknown) => ({
      data: undefined,
      error: e,
    }));
    if (controller.signal.aborted) return;
    inFlight.current = null;
    setLoading(false);
    if (body !== undefined || !(data instanceof Blob)) {
      setError(
        isGone(body)
          ? 'Demande déjà traitée : le document n’est plus consultable.'
          : apiErrorMessage(body, 'Impossible d’afficher le document.'),
      );
      return;
    }
    if (!RENDERABLE_TYPES.has(data.type)) {
      setError('Format de document non pris en charge.');
      return;
    }
    // Re-typed explicitly: the rendered blob carries the checked type only.
    const typed = new Blob([data], { type: data.type });
    setLoaded({ url: URL.createObjectURL(typed), isPdf: data.type === 'application/pdf' });
  };

  if (loaded) {
    return loaded.isPdf ? (
      <Box
        component="iframe"
        title={label}
        src={loaded.url}
        w="100%"
        bd={0}
        className="app-document"
      />
    ) : (
      <Box component="img" alt={label} src={loaded.url} maw="100%" />
    );
  }
  return (
    <Stack gap="xs" align="flex-start">
      <Button variant="light" size="xs" loading={loading} onClick={() => void open()}>
        {openLabel}
      </Button>
      {error && <Alert color="orange">{error}</Alert>}
    </Stack>
  );
}
