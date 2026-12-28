import {
  Accordion,
  Alert,
  Badge,
  Box,
  Button,
  Card,
  Code,
  Group,
  List,
  Modal,
  Stack,
  Text,
  Textarea,
  Title,
} from '@mantine/core';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useParams } from 'react-router';
import {
  competitionsControllerDeleteEventResults,
  competitionsControllerImportResults,
} from '../api/generated/sdk.gen';
import type { ProgramEventDto } from '../api/generated/types.gen';
import {
  competitionProgramQuery,
  competitionQuery,
  invalidateCompetitionResults,
  unwrap,
} from '../api/queries';
import { BackToList } from '../components/BackToList';
import { CompetitionCommitteeCard } from '../components/CompetitionCommitteeCard';
import { ListSkeleton } from '../components/ListStates';
import { PageHeader } from '../components/PageHeader';
import { ResultsFileImport } from '../components/ResultsFileImport';
import { ImportError, ReportTable } from '../components/ResultsImportReport';
import { TopTurnierUrlImport } from '../components/TopTurnierUrlImport';
import { apiErrorMessage } from '../lib/apiError';
import {
  COMPETITION_STATUS_BADGES,
  competitionDates,
  eventLabel,
  resultCountLabel,
  awaitingResultsLabel,
} from '../lib/competitions';
import { csvLengthError, deletionSummary, RESULTS_CSV_COLUMNS } from '../lib/resultsImport';

function ResultsImport({ competitionId }: { competitionId: string }) {
  return (
    <Card withBorder component="section" aria-labelledby="add-results">
      <Stack>
        <Title order={2} size="h4" id="add-results">
          Ajouter les résultats
        </Title>
        <ResultsFileImport competitionId={competitionId} />
        {/* Rarer ways in, folded so that the file comes first. */}
        <Accordion variant="contained" chevronPosition="left">
          <Accordion.Item value="paste">
            <Accordion.Control>
              <Text size="sm" fw={500}>
                Coller un tableau, colonnes du fichier
              </Text>
            </Accordion.Control>
            <Accordion.Panel>
              <CsvResultsImport competitionId={competitionId} />
            </Accordion.Panel>
          </Accordion.Item>
          {/* TEMPORARY (#787), until the FFD gives access to its data (#651). */}
          <Accordion.Item value="url">
            <Accordion.Control>
              <Text size="sm" fw={500}>
                Lire un export en ligne (temporaire)
              </Text>
            </Accordion.Control>
            <Accordion.Panel>
              <TopTurnierUrlImport
                competitionId={competitionId}
                renderReport={(report, title) => <ReportTable report={report} title={title} />}
                renderError={(error, fallback) => <ImportError error={error} fallback={fallback} />}
              />
            </Accordion.Panel>
          </Accordion.Item>
        </Accordion>
      </Stack>
    </Card>
  );
}

function CsvResultsImport({ competitionId }: { competitionId: string }) {
  const qc = useQueryClient();
  const [csv, setCsv] = useState('');
  const send = (text: string, dryRun: boolean) =>
    unwrap(
      competitionsControllerImportResults({
        path: { id: competitionId },
        query: { dryRun },
        body: { csv: text },
      }),
    );
  const check = useMutation({ mutationFn: (text: string) => send(text, true) });
  const save = useMutation({
    mutationFn: (text: string) => send(text, false),
    onSuccess: () => {
      // An event with results is locked in the programme; the import is audited.
      invalidateCompetitionResults(qc, competitionId);
      void qc.invalidateQueries({ queryKey: ['admin', 'audit'] });
    },
  });

  const changeCsv = (text: string) => {
    setCsv(text);
    check.reset();
    save.reset();
  };
  const lengthError = csvLengthError(csv);
  const empty = csv.trim() === '';
  // « Importer » only sends the very text a dry run accepted.
  const verified = check.isSuccess && check.variables === csv;
  const imported = save.isSuccess && save.variables === csv;

  return (
    <Stack>
      <Text size="sm">
        Collez le classement publié par l'organisateur (séparateur « ; » ou « , », ligne d'en-tête
        obligatoire), vérifiez-le, puis importez-le. Un tableau invalide n'importe rien ; réimporter
        un tableau corrigé met les lignes à jour.
      </Text>
      <Stack gap={4}>
        <Text size="sm" fw={500}>
          Colonnes
        </Text>
        <List size="sm" spacing={2}>
          {RESULTS_CSV_COLUMNS.map((c) => (
            <List.Item key={c.name}>
              <Code>{c.name}</Code>
              {c.required ? '' : ' (facultative)'} : {c.help}
            </List.Item>
          ))}
        </List>
      </Stack>
      <EventIdentifiers competitionId={competitionId} />
      <Textarea
        label="Contenu CSV"
        placeholder={
          'epreuve;tour;classement;couple\nLatines Adultes Avancé;Finale;1;Martin / Durand'
        }
        autosize
        minRows={6}
        maxRows={16}
        styles={{ input: { fontFamily: 'var(--mantine-font-family-monospace)' } }}
        value={csv}
        onChange={(e) => changeCsv(e.currentTarget.value)}
        error={lengthError}
      />
      <Group>
        <Button
          variant="light"
          disabled={empty || lengthError !== null}
          loading={check.isPending}
          onClick={() => {
            save.reset();
            check.mutate(csv);
          }}
        >
          Vérifier
        </Button>
        <Button
          disabled={!verified || imported}
          loading={save.isPending}
          onClick={() => save.mutate(csv)}
        >
          Importer
        </Button>
      </Group>
      {check.isError && check.variables === csv && (
        <ImportError error={check.error} fallback="Vérification impossible." />
      )}
      {verified && !imported && !save.isError && (
        <Alert color="blue" title="Fichier valide : rien n'a encore été importé">
          <Text size="sm" mb="xs">
            Aperçu de l'import :
          </Text>
          <ReportTable report={check.data} title="Aperçu de l'import" />
        </Alert>
      )}
      {save.isError && <ImportError error={save.error} fallback="Import impossible." />}
      {imported && (
        <Alert color="green" title="Résultats importés">
          <ReportTable report={save.data} title="Bilan de l'import" />
        </Alert>
      )}
    </Stack>
  );
}

/** Identifiers for the `epreuve` column, only needed when two events share a name. */
function EventIdentifiers({ competitionId }: { competitionId: string }) {
  const program = useQuery(competitionProgramQuery(competitionId));
  if (!program.data?.events.length) return null;
  return (
    <Stack gap={4}>
      <Text size="sm" fw={500}>
        Identifiants des épreuves
      </Text>
      <Text size="sm">
        La colonne <Code>epreuve</Code> accepte le nom de l'épreuve, ou son identifiant si deux
        épreuves portent le même nom.
      </Text>
      <List size="sm" spacing={2}>
        {program.data.events.map((event) => (
          <List.Item key={event.id}>
            {eventLabel(event)} : <Code style={{ overflowWrap: 'anywhere' }}>{event.id}</Code>
          </List.Item>
        ))}
      </List>
    </Stack>
  );
}

interface Deletion {
  eventId: string;
  label: string;
  summary: string;
}

function EventsResults({ competitionId, past }: { competitionId: string; past: boolean }) {
  const qc = useQueryClient();
  const program = useQuery(competitionProgramQuery(competitionId));
  const [target, setTarget] = useState<ProgramEventDto | null>(null);
  const [done, setDone] = useState<Deletion | null>(null);
  const remove = useMutation({
    mutationFn: (event: ProgramEventDto) =>
      unwrap(
        competitionsControllerDeleteEventResults({
          path: { id: competitionId },
          query: { eventId: event.id },
        }),
      ),
    onSuccess: (report, event) => {
      setDone({ eventId: event.id, label: eventLabel(event), summary: deletionSummary(report) });
      setTarget(null);
      invalidateCompetitionResults(qc, competitionId);
      void qc.invalidateQueries({ queryKey: ['admin', 'audit'] });
    },
  });
  const close = () => {
    setTarget(null);
    remove.reset();
  };

  return (
    <Card withBorder>
      <Stack>
        <Title order={2} size="h4">
          Épreuves
        </Title>
        <Text size="sm" c="dimmed">
          Pour corriger un classement, un club ou un statut, déposez le fichier corrigé : les lignes
          sont mises à jour. Pour corriger un nom, un dossard ou un tour, supprimez d'abord les
          résultats importés de l'épreuve, sinon l'ancienne ligne resterait affichée.
        </Text>
        {done && (
          <Alert
            color="green"
            title={`Épreuve « ${done.label} »`}
            withCloseButton
            onClose={() => setDone(null)}
          >
            {done.summary}
          </Alert>
        )}
        {program.isError && (
          <Alert color="red">
            {apiErrorMessage(program.error, 'Impossible de charger les épreuves.')}
          </Alert>
        )}
        {program.isPending && <ListSkeleton rows={3} />}
        {program.data && program.data.events.length === 0 && (
          <Text size="sm">Cette compétition n'a aucune épreuve.</Text>
        )}
        {program.data && program.data.events.length > 0 && (
          <Text size="sm" fw={500}>
            {awaitingResultsLabel({
              eventCount: program.data.events.length,
              eventsWithResults: program.data.events.filter((e) => e.resultCount > 0).length,
            })}
          </Text>
        )}
        {program.data?.events.map((event) => (
          // Rows of the card, separated by a rule: not a card inside the card.
          <Box
            key={event.id}
            pt="sm"
            style={{ borderTop: '1px solid var(--mantine-color-default-border)' }}
          >
            <Group justify="space-between" wrap="wrap" gap="xs">
              <Stack gap={2} miw={0}>
                <Group gap="xs">
                  <Text fw={500}>{eventLabel(event)}</Text>
                  <Badge
                    variant="light"
                    color={event.resultCount > 0 ? 'green' : past ? 'orange' : 'gray'}
                  >
                    {event.resultCount === 0 && past
                      ? 'Résultats attendus'
                      : resultCountLabel(event.resultCount)}
                  </Badge>
                </Group>
              </Stack>
              {event.resultCount > 0 && (
                <Button
                  variant="outline"
                  color="red"
                  size="xs"
                  aria-label={`Supprimer les résultats importés : ${eventLabel(event)}`}
                  onClick={() => {
                    remove.reset();
                    setTarget(event);
                  }}
                >
                  Supprimer les résultats importés
                </Button>
              )}
            </Group>
          </Box>
        ))}
      </Stack>
      <Modal opened={target !== null} onClose={close} title="Supprimer les résultats importés">
        {target && (
          <Stack>
            <Text size="sm">
              Les résultats importés de l'épreuve « {eventLabel(target)} » seront supprimés. Les
              lignes anonymisées (compte ou partenaire supprimé) sont conservées.
            </Text>
            {remove.isError && (
              <Alert color="red">{apiErrorMessage(remove.error, 'Suppression impossible.')}</Alert>
            )}
            <Group justify="flex-end">
              <Button variant="default" onClick={close}>
                Annuler
              </Button>
              <Button color="red" loading={remove.isPending} onClick={() => remove.mutate(target)}>
                Supprimer
              </Button>
            </Group>
          </Stack>
        )}
      </Modal>
    </Card>
  );
}

export function CompetitionDetailPage() {
  const { id = '' } = useParams();
  // Another competition starts afresh: a results file checked for one must
  // never be saved on the next.
  return <CompetitionRecord key={id} id={id} />;
}

function CompetitionRecord({ id }: { id: string }) {
  const competition = useQuery(competitionQuery(id));

  if (competition.isError) {
    return (
      <Stack>
        <BackToList listPath="/competitions" />
        <Alert color="red">Compétition introuvable ou erreur serveur.</Alert>
      </Stack>
    );
  }
  if (!competition.data) return <ListSkeleton rows={5} />;
  const c = competition.data;
  const status = c.status ? (COMPETITION_STATUS_BADGES[c.status] ?? null) : null;

  // Nothing to import before the first day: the events come first.
  const upcoming = c.status === 'UPCOMING';

  return (
    <Stack>
      <BackToList listPath="/competitions" />
      <PageHeader
        title={c.title}
        badges={
          status && (
            <Badge variant="light" color={status.color}>
              {status.label}
            </Badge>
          )
        }
        // Two short facts under the title rather than a full-width card of their own.
        description={
          <Group component="span" gap="lg" wrap="wrap">
            <span>Dates : {competitionDates(c)}</span>
            <span>Lieu : {c.place ?? '—'}</span>
          </Group>
        }
      />
      {!upcoming && <ResultsImport competitionId={c.id} />}
      <EventsResults competitionId={c.id} past={c.status === 'PAST'} />
      <CompetitionCommitteeCard competitionId={c.id} />
      {upcoming && <ResultsImport competitionId={c.id} />}
    </Stack>
  );
}
