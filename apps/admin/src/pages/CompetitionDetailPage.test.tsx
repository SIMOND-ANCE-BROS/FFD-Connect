import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { type UserEvent } from '@testing-library/user-event';
import { Link, Route, Routes } from 'react-router';
import { vi } from 'vitest';
import * as sdk from '../api/generated/sdk.gen';
import * as resultsFile from '../lib/resultsFile';
import type { Recognition } from '../lib/resultsFile';
import { MAX_RESULTS_CSV_LENGTH } from '../lib/resultsImport';
import { createTestQueryClient, fill, renderWithProviders, setupUser } from '../test/render';
import { competitionQuery } from '../api/queries';
import { CompetitionDetailPage } from './CompetitionDetailPage';

const CSV = 'epreuve;tour;classement;couple\nLatines Adultes Avancé;Finale;1;Martin / Durand';

const report = (overrides: Record<string, unknown> = {}) => ({
  dryRun: true,
  created: 3,
  updated: 1,
  unchanged: 0,
  relinked: 0,
  anonymisedKept: 0,
  linked: 2,
  unlinked: 2,
  ...overrides,
});

const event = (overrides: Record<string, unknown> = {}) => ({
  id: 'ev-lat',
  eventKind: 'CLASSIFICATRICE',
  eventType: 'COUPLE',
  category: 'Latin',
  ageGroup: 'Adultes',
  ageGroups: ['Adultes'],
  level: 'Avancé',
  openLevels: [],
  locked: true,
  resultCount: 12,
  ...overrides,
});

const ok = (data: unknown) => ({ data, error: undefined });

/** The list's import status (#846) is refreshed with the programme. */
const RESULTS_STATUS_KEY = { queryKey: ['admin', 'competitions', 'results-status'] };
const PROGRAM_KEY = { queryKey: ['admin', 'competitions', 'program', 'comp-1'] };

let user: UserEvent;

function renderPage(date = '2026-11-07T09:00:00.000Z') {
  vi.spyOn(sdk, 'competitionsControllerFindOne').mockResolvedValue(
    ok({
      id: 'comp-1',
      title: 'Open de Lyon',
      date,
      endDate: null,
      city: 'Lyon',
      status: 'PAST',
    }) as never,
  );
  const program = vi.spyOn(sdk, 'competitionsControllerGetProgram').mockResolvedValue(
    ok({
      competitionId: 'comp-1',
      syncedFromFfd: true,
      eventsSource: null,
      programEditedAt: null,
      events: [
        event(),
        event({
          id: 'ev-std',
          category: 'Standard',
          level: null,
          locked: false,
          resultCount: 0,
        }),
      ],
      schedule: [],
    }) as never,
  );
  vi.spyOn(sdk, 'adminCommitteesControllerList').mockResolvedValue(
    ok({ committees: [], unattachedClubCount: 0 }) as never,
  );
  vi.spyOn(sdk, 'adminCommitteesControllerCompetitionCommittee').mockResolvedValue(
    ok({ committeeId: null }) as never,
  );
  const queryClient = createTestQueryClient();
  const invalidate = vi.spyOn(queryClient, 'invalidateQueries');
  renderWithProviders(
    <>
      <Link to="/competitions/comp-2">another competition</Link>
      <Routes>
        <Route path="/competitions/:id" element={<CompetitionDetailPage />} />
      </Routes>
    </>,
    { route: '/competitions/comp-1', queryClient },
  );
  return { program, invalidate, queryClient };
}

const fileInput = () => document.querySelector<HTMLInputElement>('input[type="file"]')!;
const openPaste = async () =>
  user.click(await screen.findByRole('button', { name: 'Coller un tableau, colonnes du fichier' }));
const saveButton = () => screen.getByRole('button', { name: 'Enregistrer les résultats' });
const csvInput = () => screen.getByRole('textbox', { name: 'Contenu CSV' });
const checkButton = () => screen.getByRole('button', { name: 'Vérifier' });
const importButton = () => screen.getByRole('button', { name: 'Importer' });

describe('CompetitionDetailPage', () => {
  it.each([
    ['2099-11-07T09:00:00.000Z', ['Épreuves', 'Ajouter les résultats']],
    ['2020-11-07T09:00:00.000Z', ['Ajouter les résultats', 'Épreuves']],
  ])('puts the results after the events until the first day: %s (#1476)', async (date, order) => {
    renderPage(date);
    await screen.findByText('Ajouter les résultats');
    const titles = screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent);
    expect(titles.filter((t) => order.includes(t!))).toEqual(order);
  });

  beforeEach(() => {
    vi.restoreAllMocks();
    user = setupUser();
  });

  it('shows the competition, the CSV columns and its events', async () => {
    renderPage();
    expect(await screen.findByRole('heading', { name: 'Open de Lyon' })).toBeInTheDocument();
    expect(screen.getByText('Terminée')).toBeInTheDocument();
    expect(screen.getByText('Lieu : Lyon')).toBeInTheDocument();
    expect(await screen.findByText('Latines Adultes Avancé')).toBeInTheDocument();
    expect(screen.getByText('Standards Adultes')).toBeInTheDocument();
    // Results already imported, per event and in all (#846).
    expect(screen.getByText('12 résultats')).toBeInTheDocument();
    expect(screen.getByText('Résultats attendus')).toBeInTheDocument();
    expect(screen.getByText('1 épreuve sur 2 sans résultats')).toBeInTheDocument();
    // Only an event that has results can lose them.
    expect(
      screen.getAllByRole('button', { name: /^Supprimer les résultats importés/ }),
    ).toHaveLength(1);
    // The column reference and the internal identifiers are folded away.
    expect(screen.queryByRole('textbox', { name: 'Contenu CSV' })).toBeNull();
    expect(screen.queryByText('ev-lat')).toBeNull();
    await openPaste();
    expect(screen.getByText('licences')).toBeInTheDocument();
    expect(screen.getByText('ev-lat')).toBeInTheDocument();
    expect(checkButton()).toBeDisabled();
    expect(importButton()).toBeDisabled();
  });

  it('previews a valid file, then imports it and shows the report', async () => {
    const { invalidate } = renderPage();
    const send = vi
      .spyOn(sdk, 'competitionsControllerImportResults')
      .mockResolvedValueOnce(ok(report()) as never)
      .mockResolvedValueOnce(
        ok(report({ dryRun: false, relinked: null, anonymisedKept: null })) as never,
      );
    await openPaste();
    await fill(user, csvInput(), CSV);
    expect(importButton()).toBeDisabled();
    await user.click(checkButton());

    const preview = await screen.findByRole('table', { name: "Aperçu de l'import" });
    expect(within(preview).getByRole('row', { name: 'Créées 3' })).toBeInTheDocument();
    expect(within(preview).getByRole('row', { name: 'Sans compte 2' })).toBeInTheDocument();
    expect(send).toHaveBeenLastCalledWith({
      path: { id: 'comp-1' },
      query: { dryRun: true },
      body: { csv: CSV },
    });
    expect(invalidate).not.toHaveBeenCalledWith(RESULTS_STATUS_KEY);

    await user.click(importButton());
    const final = await screen.findByRole('table', { name: "Bilan de l'import" });
    expect(screen.getByText('Résultats importés')).toBeInTheDocument();
    expect(
      within(final).getByRole('row', { name: 'Rattachements modifiés non communiqué' }),
    ).toBeInTheDocument();
    expect(send).toHaveBeenLastCalledWith({
      path: { id: 'comp-1' },
      query: { dryRun: false },
      body: { csv: CSV },
    });
    expect(screen.queryByRole('table', { name: "Aperçu de l'import" })).not.toBeInTheDocument();
    expect(importButton()).toBeDisabled();
    // The import refreshes the counts per event and the status of the list.
    expect(invalidate).toHaveBeenCalledWith(PROGRAM_KEY);
    expect(invalidate).toHaveBeenCalledWith(RESULTS_STATUS_KEY);
  });

  it('needs a new dry run once the text changes', async () => {
    renderPage();
    vi.spyOn(sdk, 'competitionsControllerImportResults').mockResolvedValue(ok(report()) as never);
    await openPaste();
    await fill(user, csvInput(), CSV);
    await user.click(checkButton());
    await waitFor(() => expect(importButton()).toBeEnabled());
    await user.type(csvInput(), ' ');
    expect(importButton()).toBeDisabled();
    expect(screen.queryByRole('table', { name: "Aperçu de l'import" })).not.toBeInTheDocument();
  });

  it('lists the line errors of a refused file and keeps « Importer » disabled', async () => {
    renderPage();
    vi.spyOn(sdk, 'competitionsControllerImportResults').mockResolvedValue({
      data: undefined,
      error: {
        statusCode: 400,
        message: "Fichier de résultats invalide : rien n'a été importé",
        errors: [
          { line: 2, message: 'classement invalide' },
          { line: 5, message: 'épreuve inconnue' },
        ],
      },
    } as never);
    await openPaste();
    await fill(user, csvInput(), CSV);
    await user.click(checkButton());

    expect(
      await screen.findByText("Fichier de résultats invalide : rien n'a été importé"),
    ).toBeInTheDocument();
    const errors = screen.getByRole('table', { name: 'Lignes en erreur' });
    expect(within(errors).getByRole('row', { name: '2 classement invalide' })).toBeInTheDocument();
    expect(within(errors).getByRole('row', { name: '5 épreuve inconnue' })).toBeInTheDocument();
    expect(importButton()).toBeDisabled();
  });

  it('shows the API message of a refusal without line errors', async () => {
    renderPage();
    vi.spyOn(sdk, 'competitionsControllerImportResults').mockResolvedValue({
      data: undefined,
      error: { statusCode: 503, message: 'Import des résultats indisponible' },
    } as never);
    await openPaste();
    await fill(user, csvInput(), CSV);
    await user.click(checkButton());
    expect(await screen.findByText('Import des résultats indisponible')).toBeInTheDocument();
    expect(screen.queryByRole('table', { name: 'Lignes en erreur' })).not.toBeInTheDocument();
  });

  describe('from one file (#1421)', () => {
    const csvFile = (text = CSV, name = 'resultats.csv') =>
      new File([text], name, { type: 'text/csv' });

    it('forgets a checked file when another competition is opened (#1423)', async () => {
      const { queryClient } = renderPage();
      vi.spyOn(sdk, 'competitionsControllerImportResults').mockResolvedValue(ok(report()) as never);
      await screen.findByRole('heading', { name: 'Open de Lyon' });
      // Already read: no skeleton comes between the two pages.
      const first = queryClient.getQueryData(competitionQuery('comp-1').queryKey);
      queryClient.setQueryData(competitionQuery('comp-2').queryKey, first);
      await user.upload(fileInput(), csvFile());
      await screen.findByRole('button', { name: 'Enregistrer les résultats' });

      await user.click(screen.getByRole('link', { name: 'another competition' }));
      expect(screen.getByRole('heading', { name: 'Open de Lyon' })).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'Enregistrer les résultats' })).toBeNull();
    });

    it('checks a CSV file at once, and saves it only on « Enregistrer »', async () => {
      const { invalidate } = renderPage();
      const send = vi
        .spyOn(sdk, 'competitionsControllerImportResults')
        .mockResolvedValueOnce(ok(report()) as never)
        .mockResolvedValueOnce(ok(report({ dryRun: false })) as never);
      await screen.findByRole('heading', { name: 'Open de Lyon' });
      await user.upload(fileInput(), csvFile());
      await screen.findByRole('table', { name: 'Aperçu de l’import' });
      expect(screen.getByText(/Tableau CSV/, { selector: 'p' })).toHaveTextContent(
        'resultats.csv : Tableau CSV',
      );
      expect(send).toHaveBeenCalledTimes(1);
      expect(send).toHaveBeenLastCalledWith({
        path: { id: 'comp-1' },
        query: { dryRun: true },
        body: { csv: CSV },
      });
      expect(invalidate).not.toHaveBeenCalledWith(RESULTS_STATUS_KEY);
      await user.click(saveButton());
      await screen.findByRole('table', { name: 'Bilan de l’import' });
      expect(send).toHaveBeenLastCalledWith({
        path: { id: 'comp-1' },
        query: { dryRun: false },
        body: { csv: CSV },
      });
      expect(invalidate).toHaveBeenCalledWith(PROGRAM_KEY);
      expect(invalidate).toHaveBeenCalledWith(RESULTS_STATUS_KEY);
      await user.click(screen.getByRole('button', { name: 'Ajouter un autre fichier' }));
      expect(screen.getByRole('button', { name: 'Choisir un fichier' })).toBeInTheDocument();
    });

    it('accepts a dropped file, and forgets it on « Annuler »', async () => {
      renderPage();
      const send = vi
        .spyOn(sdk, 'competitionsControllerImportResults')
        .mockResolvedValue(ok(report()) as never);
      fireEvent.drop(await screen.findByTestId('results-drop'), {
        dataTransfer: { files: [csvFile()], items: [] },
      });
      await screen.findByRole('table', { name: 'Aperçu de l’import' });
      await user.click(screen.getByRole('button', { name: 'Annuler' }));
      expect(screen.getByTestId('results-drop')).toBeInTheDocument();
      expect(send).toHaveBeenCalledTimes(1);
    });

    it('lists the line errors of a refused file and offers no way to save it', async () => {
      renderPage();
      vi.spyOn(sdk, 'competitionsControllerImportResults').mockResolvedValue({
        data: undefined,
        error: {
          statusCode: 400,
          message: "Fichier de résultats invalide : rien n'a été importé",
          errors: [{ line: 2, message: 'classement invalide' }],
        },
      } as never);
      await screen.findByRole('heading', { name: 'Open de Lyon' });
      await user.upload(fileInput(), csvFile());
      expect(
        within(await screen.findByRole('table', { name: 'Lignes en erreur' })).getByRole('row', {
          name: '2 classement invalide',
        }),
      ).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'Enregistrer les résultats' })).toBeNull();
      expect(screen.getByTestId('results-drop')).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'Vérifier à nouveau' })).toBeNull();
    });

    it('takes the same file name again once corrected', async () => {
      renderPage();
      const send = vi
        .spyOn(sdk, 'competitionsControllerImportResults')
        .mockResolvedValue(ok(report()) as never);
      await screen.findByRole('heading', { name: 'Open de Lyon' });
      await user.upload(fileInput(), csvFile(' '));
      expect(await screen.findByRole('alert')).toHaveTextContent(/vide/);
      // A browser fires no change event while the input keeps the same name.
      expect(fileInput().value).toBe('');
      await user.upload(fileInput(), csvFile());
      await screen.findByRole('table', { name: 'Aperçu de l’import' });
      expect(send).toHaveBeenCalledTimes(1);
    });

    it('only checks the last file given, however long the first one takes to read', async () => {
      let first: (value: Recognition) => void = () => undefined;
      vi.spyOn(resultsFile, 'recogniseDrop').mockReturnValueOnce(
        new Promise((resolve) => (first = resolve)),
      );
      renderPage();
      const send = vi
        .spyOn(sdk, 'competitionsControllerImportResults')
        .mockResolvedValue(ok(report()) as never);
      await screen.findByRole('heading', { name: 'Open de Lyon' });
      await user.upload(fileInput(), csvFile('old', 'ancien.csv'));
      await user.upload(fileInput(), csvFile());
      await screen.findByRole('table', { name: 'Aperçu de l’import' });
      await act(async () => first({ file: { kind: 'csv', name: 'ancien.csv', text: 'old' } }));
      expect(screen.getByText('resultats.csv')).toBeInTheDocument();
      expect(send).toHaveBeenCalledTimes(1);
    });

    it('says so when a dropped file cannot be read', async () => {
      renderPage();
      const entry = {
        isFile: true,
        file: (_ok: unknown, fail: (e: Error) => void) => fail(new Error('gone')),
      };
      fireEvent.drop(await screen.findByTestId('results-drop'), {
        dataTransfer: { files: [], items: [{ webkitGetAsEntry: () => entry }] },
      });
      expect(await screen.findByRole('alert')).toHaveTextContent('Lecture du fichier impossible.');
    });

    it('refuses a file over 80 000 characters without sending it', async () => {
      renderPage();
      const send = vi.spyOn(sdk, 'competitionsControllerImportResults');
      await screen.findByRole('heading', { name: 'Open de Lyon' });
      await user.upload(fileInput(), csvFile('a'.repeat(MAX_RESULTS_CSV_LENGTH + 1)));
      expect(await screen.findByRole('alert')).toHaveTextContent(/Fichier trop volumineux/);
      expect(send).not.toHaveBeenCalled();
    });
  });

  it('refuses a pasted text over 80 000 characters', async () => {
    renderPage();
    await openPaste();
    const input = csvInput();
    await fill(user, input, 'a'.repeat(MAX_RESULTS_CSV_LENGTH + 1));
    expect(screen.getByText(/Fichier trop volumineux/)).toBeInTheDocument();
    expect(checkButton()).toBeDisabled();
  });

  it('deletes the imported results of an event after confirmation', async () => {
    const { program, invalidate } = renderPage();
    const remove = vi
      .spyOn(sdk, 'competitionsControllerDeleteEventResults')
      .mockResolvedValue(ok({ deleted: 4, anonymisedKept: 1 }) as never);
    await user.click(
      await screen.findByRole('button', {
        name: 'Supprimer les résultats importés : Latines Adultes Avancé',
      }),
    );
    const dialog = screen.getByRole('dialog', { name: 'Supprimer les résultats importés' });
    expect(within(dialog).getByText(/« Latines Adultes Avancé »/)).toBeInTheDocument();
    expect(remove).not.toHaveBeenCalled();

    await user.click(within(dialog).getByRole('button', { name: 'Supprimer' }));
    expect(
      await screen.findByText(
        '4 résultats supprimés ; 1 ligne anonymisée conservée (effacement RGPD).',
      ),
    ).toBeInTheDocument();
    expect(remove).toHaveBeenCalledWith({
      path: { id: 'comp-1' },
      query: { eventId: 'ev-lat' },
    });
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    // The programme is reloaded: an event without results is no longer locked.
    await waitFor(() => expect(program).toHaveBeenCalledTimes(2));
    expect(invalidate).toHaveBeenCalledWith(RESULTS_STATUS_KEY);
  });

  it('cancels a deletion without calling the API', async () => {
    renderPage();
    const remove = vi.spyOn(sdk, 'competitionsControllerDeleteEventResults');
    await user.click(
      await screen.findByRole('button', {
        name: 'Supprimer les résultats importés : Latines Adultes Avancé',
      }),
    );
    await user.click(screen.getByRole('button', { name: 'Annuler' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(remove).not.toHaveBeenCalled();
  });

  it('keeps the dialog open with the API message when the deletion fails', async () => {
    renderPage();
    vi.spyOn(sdk, 'competitionsControllerDeleteEventResults').mockResolvedValue({
      data: undefined,
      error: { statusCode: 403, message: 'Accès refusé' },
    } as never);
    await user.click(
      await screen.findByRole('button', {
        name: 'Supprimer les résultats importés : Latines Adultes Avancé',
      }),
    );
    await user.click(screen.getByRole('button', { name: 'Supprimer' }));
    const dialog = screen.getByRole('dialog');
    expect(await within(dialog).findByText('Accès refusé')).toBeInTheDocument();
  });

  describe('TopTurnier export (#786)', () => {
    const mapping = [
      {
        folder: '3-nat_adultsavancelat',
        label: 'Nat, Adults Avancé Latin',
        status: 'MATCHED',
        eventId: 'ev-lat',
        eventName: 'Latines Adulte Avancé',
        exact: true,
        rows: 3,
        message: null,
      },
      {
        folder: '19-nat_youthadultsdebutantlat',
        label: 'Nat, Youth/Adults Débutant Latin',
        status: 'NO_RESULTS',
        eventId: 'ev-x',
        eventName: 'Latines Youth Débutant',
        exact: false,
        rows: 0,
        message: 'pas de classement final (erg.htm) dans l’export',
      },
      {
        folder: '60-x',
        label: 'Gala, Formation Show',
        status: 'UNMATCHED',
        eventId: null,
        eventName: null,
        exact: null,
        rows: 1,
        message: 'type d’épreuve non reconnu',
      },
    ];
    const zip = () => new File(['PK\x03\x04'], 'export.zip', { type: 'application/zip' });

    async function openTopTurnier() {
      renderPage();
      await screen.findByRole('heading', { name: 'Open de Lyon' });
      return fileInput();
    }

    it('checks the archive, shows the event mapping, then imports it', async () => {
      const input = await openTopTurnier();
      const send = vi
        .spyOn(sdk, 'competitionsControllerImportTopTurnierResults')
        .mockResolvedValueOnce(ok({ ...report(), events: mapping }) as never)
        .mockResolvedValueOnce(ok({ ...report({ dryRun: false }), events: mapping }) as never);
      const file = zip();
      await user.upload(input, file);

      const table = await screen.findByRole('table', { name: 'Correspondance des épreuves' });
      expect(screen.getByText(/Export TopTurnier/, { selector: 'p' })).toHaveTextContent(
        'export.zip : Export TopTurnier',
      );
      expect(screen.getByText('1 épreuve importée sur 3')).toBeInTheDocument();
      expect(
        within(table).getByRole('row', {
          name: 'Nat, Adults Avancé Latin Importée Latines Adulte Avancé 3 —',
        }),
      ).toBeInTheDocument();
      expect(
        within(table).getByText(
          'classes d’âge réunies : vérifier l’épreuve ; pas de classement final (erg.htm) dans l’export',
        ),
      ).toBeInTheDocument();
      expect(within(table).getByText('Non reconnue')).toBeInTheDocument();
      expect(screen.getByRole('table', { name: 'Aperçu de l’import' })).toBeInTheDocument();
      expect(send).toHaveBeenLastCalledWith({
        path: { id: 'comp-1' },
        query: { dryRun: true },
        body: { file },
      });

      await user.click(saveButton());
      expect(await screen.findByRole('table', { name: 'Bilan de l’import' })).toBeInTheDocument();
      expect(send).toHaveBeenLastCalledWith({
        path: { id: 'comp-1' },
        query: { dryRun: false },
        body: { file },
      });
      expect(screen.queryByRole('button', { name: 'Enregistrer les résultats' })).toBeNull();
    });

    it('shows the refusal, its line errors and the mapping', async () => {
      const input = await openTopTurnier();
      vi.spyOn(sdk, 'competitionsControllerImportTopTurnierResults').mockResolvedValue({
        data: undefined,
        error: {
          statusCode: 400,
          message: "Fichier de résultats invalide : rien n'a été importé",
          errors: [{ line: 4, message: '« OC, Sen.I/II Standard », ligne 2 : couple manquant' }],
          events: [{ ...mapping[0], status: 'INVALID', message: 'ligne 2 : couple manquant' }],
        },
      } as never);
      await user.upload(input, zip());
      expect(
        await screen.findByText("Fichier de résultats invalide : rien n'a été importé"),
      ).toBeInTheDocument();
      expect(screen.getByRole('table', { name: 'Lignes en erreur' })).toBeInTheDocument();
      expect(screen.getByText('Illisible')).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'Enregistrer les résultats' })).toBeNull();
    });

    it('shows a failed import with its mapping', async () => {
      const input = await openTopTurnier();
      vi.spyOn(sdk, 'competitionsControllerImportTopTurnierResults')
        .mockResolvedValueOnce(ok({ ...report(), events: mapping }) as never)
        .mockResolvedValueOnce({
          data: undefined,
          error: { statusCode: 503, message: 'Import indisponible', events: mapping },
        } as never);
      await user.upload(input, zip());
      await screen.findByRole('table', { name: 'Correspondance des épreuves' });
      await user.click(saveButton());
      expect(await screen.findByText('Import indisponible')).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Réessayer' })).toBeEnabled();
      expect(
        screen.getByRole('table', { name: 'Correspondance des épreuves' }),
      ).toBeInTheDocument();
    });

    it('refuses an archive over 10 MB without sending it', async () => {
      const input = await openTopTurnier();
      const send = vi.spyOn(sdk, 'competitionsControllerImportTopTurnierResults');
      const big = new File(['PK\x03\x04'], 'gros.zip', { type: 'application/zip' });
      Object.defineProperty(big, 'size', { value: 10 * 1024 * 1024 + 1 });
      await user.upload(input, big);
      expect(await screen.findByRole('alert')).toHaveTextContent(/Archive trop volumineuse/);
      expect(send).not.toHaveBeenCalled();
    });

    describe('URL import (#787, temporary)', () => {
      const URL_OK = 'https://chairperson.ddsbagnols.com/2026/x/index.htm';

      async function openUrl() {
        renderPage();
        await screen.findByRole('heading', { name: 'Open de Lyon' });
        await user.click(
          screen.getByRole('button', { name: 'Lire un export en ligne (temporaire)' }),
        );
        return screen.getByRole('textbox', { name: /Adresse de l’export TopTurnier/ });
      }

      it('is flagged as temporary, checks the address, then imports it', async () => {
        const input = await openUrl();
        expect(screen.getByText('Solution temporaire')).toBeInTheDocument();
        const send = vi
          .spyOn(sdk, 'competitionsControllerImportTopTurnierUrlResults')
          .mockResolvedValueOnce(ok({ ...report(), events: mapping }) as never)
          .mockResolvedValueOnce(ok({ ...report({ dryRun: false }), events: mapping }) as never);
        const verify = screen.getByRole('button', { name: 'Vérifier l’adresse' });
        const save = screen.getByRole('button', { name: 'Importer depuis l’adresse' });
        expect(verify).toBeDisabled();
        await user.type(input, `  ${URL_OK} `);
        expect(save).toBeDisabled();
        await user.click(verify);
        await screen.findByRole('table', { name: 'Correspondance des épreuves' });
        expect(
          screen.getByRole('table', { name: 'Aperçu de l’import par adresse' }),
        ).toBeInTheDocument();
        expect(send).toHaveBeenLastCalledWith({
          path: { id: 'comp-1' },
          query: { dryRun: true },
          body: { url: URL_OK },
        });
        await user.click(save);
        expect(
          await screen.findByRole('table', { name: 'Bilan de l’import par adresse' }),
        ).toBeInTheDocument();
        expect(send).toHaveBeenLastCalledWith({
          path: { id: 'comp-1' },
          query: { dryRun: false },
          body: { url: URL_OK },
        });
      });

      it('shows a refusal (feature off or unsafe address) and requires a new check after an edit', async () => {
        const input = await openUrl();
        vi.spyOn(sdk, 'competitionsControllerImportTopTurnierUrlResults')
          .mockResolvedValueOnce({
            data: undefined,
            error: {
              statusCode: 404,
              message: 'Import par adresse TopTurnier désactivé sur cet environnement',
            },
          } as never)
          .mockResolvedValueOnce(ok({ ...report(), events: mapping }) as never);
        await user.type(input, URL_OK);
        await user.click(screen.getByRole('button', { name: 'Vérifier l’adresse' }));
        expect(
          await screen.findByText('Import par adresse TopTurnier désactivé sur cet environnement'),
        ).toBeInTheDocument();
        await user.click(screen.getByRole('button', { name: 'Vérifier l’adresse' }));
        await screen.findByRole('table', { name: 'Correspondance des épreuves' });
        const save = screen.getByRole('button', { name: 'Importer depuis l’adresse' });
        expect(save).toBeEnabled();
        await user.type(input, 'x');
        expect(save).toBeDisabled();
      });
    });
  });
});
