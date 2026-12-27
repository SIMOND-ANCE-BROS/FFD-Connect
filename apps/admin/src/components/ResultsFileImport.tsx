import { Alert, Button, FileButton, Group, Loader, Paper, Stack, Text } from '@mantine/core';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import {
  competitionsControllerImportResults,
  competitionsControllerImportTopTurnierResults,
} from '../api/generated/sdk.gen';
import { invalidateCompetitionResults, unwrap } from '../api/queries';
import { droppedFiles } from '../lib/files';
import { recogniseDrop, type Recognition, type ResultsFile } from '../lib/resultsFile';
import { lineErrors } from '../lib/resultsImport';
import { eventMappings } from '../lib/topturnierImport';
import { ImportError, ReportTable } from './ResultsImportReport';
import { MappingTable } from './TopTurnierMapping';

const FORMAT_LABELS: Record<ResultsFile['kind'], string> = {
  csv: 'Tableau CSV',
  topturnier: 'Export TopTurnier',
};

/**
 * Results of a competition from one dropped file (#1421): its format is
 * recognised, a dry run previews it at once, and nothing is written before
 * « Enregistrer », which only sends the very file that dry run accepted.
 */
export function ResultsFileImport({ competitionId }: { competitionId: string }) {
  const qc = useQueryClient();
  const [file, setFile] = useState<ResultsFile | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);
  const [over, setOver] = useState(false);
  // Only the last file given counts, however long an earlier one takes to read.
  const lastPick = useRef(0);
  const clearPicker = useRef<() => void>(null);
  const region = useRef<HTMLDivElement>(null);

  const send = async (f: ResultsFile, dryRun: boolean) => {
    const path = { id: competitionId };
    return f.kind === 'csv'
      ? unwrap(
          competitionsControllerImportResults({ path, query: { dryRun }, body: { csv: f.text } }),
        )
      : unwrap(
          competitionsControllerImportTopTurnierResults({
            path,
            query: { dryRun },
            body: { file: f.archive },
          }),
        );
  };
  const check = useMutation({ mutationFn: (f: ResultsFile) => send(f, true) });
  const save = useMutation({
    mutationFn: (f: ResultsFile) => send(f, false),
    onSuccess: () => {
      // An event with results is locked in the programme; the import is audited.
      invalidateCompetitionResults(qc, competitionId);
      void qc.invalidateQueries({ queryKey: ['admin', 'audit'] });
    },
  });

  const reset = () => {
    // Else picking the same file again, once corrected, would do nothing.
    clearPicker.current?.();
    lastPick.current += 1;
    setFile(null);
    setFileError(null);
    check.reset();
    save.reset();
  };

  const take = async (recognition: Promise<Recognition>) => {
    if (save.isPending) return;
    reset();
    const pick = lastPick.current;
    const result = await recognition.catch(
      (): Recognition => ({ error: 'Lecture du fichier impossible.' }),
    );
    if (pick !== lastPick.current) return;
    if ('error' in result) {
      setFileError(result.error);
      return;
    }
    setFile(result.file);
    check.mutate(result.file);
  };

  const verified = file !== null && check.isSuccess && check.variables === file;
  const imported = file !== null && save.isSuccess && save.variables === file;

  // Each step replaces the button just pressed: the focus stays in this part of
  // the page instead of going back to its top.
  const step = imported ? 'done' : verified ? 'preview' : check.isPending ? 'checking' : 'pick';
  const shownStep = useRef(step);
  useEffect(() => {
    if (shownStep.current === step) return;
    shownStep.current = step;
    if (document.activeElement === document.body) region.current?.focus();
  }, [step]);

  const content = () => {
    if (file && imported) {
      return (
        <Stack>
          <Alert color="green" title="Résultats enregistrés" role="status">
            <Stack>
              <MappingTable events={eventMappings(save.data)} />
              <ReportTable report={save.data} title="Bilan de l’import" />
            </Stack>
          </Alert>
          <Group>
            <Button variant="light" onClick={reset}>
              Ajouter un autre fichier
            </Button>
          </Group>
        </Stack>
      );
    }

    if (file && (check.isPending || verified)) {
      return (
        <Stack>
          <Text size="sm" style={{ overflowWrap: 'anywhere' }}>
            <Text span fw={700} inherit>
              {file.name}
            </Text>{' '}
            : {FORMAT_LABELS[file.kind]}
          </Text>
          {check.isPending ? (
            <Group gap="xs" role="status">
              <Loader size="sm" />
              <Text size="sm">Vérification du fichier…</Text>
            </Group>
          ) : (
            <>
              {!save.isError && (
                <Alert color="blue" title="Fichier valide : rien n’est encore enregistré">
                  <Stack>
                    <MappingTable events={eventMappings(check.data)} />
                    {check.data && <ReportTable report={check.data} title="Aperçu de l’import" />}
                  </Stack>
                </Alert>
              )}
              {save.isError && (
                <>
                  <ImportError error={save.error} fallback="Enregistrement impossible." />
                  <MappingTable events={eventMappings(save.error)} />
                </>
              )}
              <Group gap="xs">
                <Button loading={save.isPending} onClick={() => save.mutate(file)}>
                  {save.isError ? 'Réessayer' : 'Enregistrer les résultats'}
                </Button>
                <Button variant="default" disabled={save.isPending} onClick={reset}>
                  Annuler
                </Button>
              </Group>
            </>
          )}
        </Stack>
      );
    }

    return (
      <Stack>
        {fileError && <Alert color="red" title={fileError} role="alert" />}
        {file && check.isError && (
          <>
            <Text size="sm" fw={700} style={{ overflowWrap: 'anywhere' }}>
              {file.name}
            </Text>
            <ImportError error={check.error} fallback="Vérification impossible." />
            <MappingTable events={eventMappings(check.error)} />
            {/* A refused content stays refused: only an outage is worth a retry. */}
            {lineErrors(check.error).length === 0 && eventMappings(check.error).length === 0 && (
              <Group>
                <Button variant="default" onClick={() => check.mutate(file)}>
                  Vérifier à nouveau
                </Button>
              </Group>
            )}
          </>
        )}
        <Paper
          withBorder
          p="xl"
          radius="md"
          className="app-drop"
          data-over={over || undefined}
          data-testid="results-drop"
          onDragOver={(e) => {
            e.preventDefault();
            setOver(true);
          }}
          onDragLeave={() => setOver(false)}
          onDrop={(e) => {
            e.preventDefault();
            setOver(false);
            void take(droppedFiles(e.dataTransfer).then(recogniseDrop));
          }}
        >
          <Stack align="center" gap="sm">
            <Text fw={700} ta="center">
              Déposez le fichier de l’organisateur
            </Text>
            <FileButton
              resetRef={clearPicker}
              onChange={(picked) => picked && void take(recogniseDrop([picked]))}
              accept=".csv,.txt,.zip,text/csv,application/zip,application/x-zip-compressed"
            >
              {(props) => <Button {...props}>Choisir un fichier</Button>}
            </FileButton>
            <Text size="sm" c="dimmed" ta="center" maw={560}>
              Tableau CSV ou archive .zip d’un export TopTurnier : le format est reconnu tout seul.
              Rien n’est enregistré avant votre accord.
            </Text>
          </Stack>
        </Paper>
      </Stack>
    );
  };

  return (
    <div ref={region} tabIndex={-1} className="app-focus-region">
      {content()}
    </div>
  );
}
