import { Notifications, notifications } from '@mantine/notifications';
import { act, screen, within } from '@testing-library/react';
import { type UserEvent } from '@testing-library/user-event';
import { Route, Routes } from 'react-router';
import { describe, vi } from 'vitest';
import * as sdk from '../api/generated/sdk.gen';
import { fill, renderWithProviders, setupUser } from '../test/render';
import { ClubDetailPage } from './ClubDetailPage';

const empty = {
  id: 'c1',
  name: 'Club A',
  registrationMode: 'CLUB_ONLY',
  disabledAt: null,
  memberCount: 0,
  clubAccountCount: 0,
  competitionCount: 0,
  partnershipCount: 0,
  soloTeamCount: 0,
  helloAssoConfigured: false,
  paymentProvider: 'HELLOASSO',
  createdAt: '2026-01-01T00:00:00.000Z',
  members: [],
};

const busy = {
  ...empty,
  memberCount: 2,
  clubAccountCount: 1,
  competitionCount: 1,
  members: [
    {
      id: 'u1',
      firstName: 'Jeanne',
      lastName: 'Martin',
      email: 'j@x.fr',
      role: 'LICENSEE',
      extraRoles: ['CLUB'],
      disabledAt: null,
    },
    {
      id: 'u2',
      firstName: 'Paul',
      lastName: 'Durand',
      email: 'p@x.fr',
      role: 'CLUB',
      extraRoles: [],
      disabledAt: '2026-10-01T00:00:00.000Z',
    },
  ],
};

function renderPage(club: object) {
  vi.spyOn(sdk, 'adminControllerGetClub').mockResolvedValue({
    data: club,
    error: undefined,
  } as never);
  return renderWithProviders(
    <>
      <Notifications />
      <Routes>
        <Route path="/clubs/:id" element={<ClubDetailPage />} />
        <Route path="/clubs" element={<p>clubs list</p>} />
      </Routes>
    </>,
    { route: '/clubs/c1' },
  );
}

let user: UserEvent;

const openTab = async (name: string) => user.click(await screen.findByRole('tab', { name }));
const editClub = async () =>
  user.click(
    await screen.findByRole('button', { name: 'Modifier : Nom, inscriptions et paiement' }),
  );

describe('ClubDetailPage', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    user = setupUser();
    vi.spyOn(sdk, 'adminClubDisciplinesControllerGetClubDisciplines').mockResolvedValue({
      data: { disciplines: [], capabilities: [], declared: false },
      error: undefined,
    } as never);
    vi.spyOn(sdk, 'disciplinesControllerGetCatalog').mockResolvedValue({
      data: { domains: [] },
      error: undefined,
    } as never);
    vi.spyOn(sdk, 'adminControllerAuditLog').mockResolvedValue({
      data: { data: [], meta: { total: 0, skip: 0, take: 20, hasMore: false } },
      error: undefined,
    } as never);
  });

  it('confirms a rename with a before → after summary, then PATCHes only the name', async () => {
    const patch = vi.spyOn(sdk, 'adminControllerUpdateClub').mockResolvedValue({
      data: { ...empty, name: 'Club Z' },
      error: undefined,
    } as never);
    renderPage(empty);
    await editClub();
    const name = await screen.findByLabelText(/^Nom du club/);
    await fill(user, name, 'Club Z');
    await user.click(screen.getByRole('button', { name: 'Enregistrer' }));
    const dialog = await screen.findByRole('dialog');
    expect(dialog).toHaveTextContent('Club A');
    expect(dialog).toHaveTextContent('Club Z');
    expect(dialog).toHaveTextContent(/reporté/);
    await user.click(within(dialog).getByRole('button', { name: 'Confirmer' }));
    expect(patch).toHaveBeenCalledWith({ path: { id: 'c1' }, body: { name: 'Club Z' } });
  });

  it('shows the club payment connector and its state (#665)', async () => {
    renderPage({ ...empty, helloAssoConfigured: true });
    expect(await screen.findByText('HelloAsso (configuré)')).toBeInTheDocument();
    await editClub();
    expect(screen.getByRole('textbox', { name: /Paiement en ligne/ })).toHaveValue('HelloAsso');
  });

  it('says when the connector has no credentials yet (#665)', async () => {
    renderPage(empty);
    expect(await screen.findByText('HelloAsso (non configuré)')).toBeInTheDocument();
  });

  it('shows the server message when the new name is taken', async () => {
    vi.spyOn(sdk, 'adminControllerUpdateClub').mockResolvedValue({
      data: undefined,
      error: { message: 'Un club porte déjà ce nom', existingClubId: 'c2' },
      response: new Response(null, { status: 409 }),
    } as never);
    renderPage(empty);
    await editClub();
    const name = await screen.findByLabelText(/^Nom du club/);
    await fill(user, name, 'Club B');
    await user.click(screen.getByRole('button', { name: 'Enregistrer' }));
    const dialog = await screen.findByRole('dialog');
    await user.click(within(dialog).getByRole('button', { name: 'Confirmer' }));
    expect(await within(dialog).findByText('Un club porte déjà ce nom')).toBeInTheDocument();
  });

  it('explains why a club organising FFD-synced competitions cannot be renamed', async () => {
    const message =
      "Ce club organise des compétitions synchronisées avec la FFD : son nom ne peut pas être changé ici (la synchronisation rétablirait l'ancien nom).";
    vi.spyOn(sdk, 'adminControllerUpdateClub').mockResolvedValue({
      data: undefined,
      error: { statusCode: 409, message },
      response: new Response(null, { status: 409 }),
    } as never);
    renderPage(empty);
    await editClub();
    const name = await screen.findByLabelText(/^Nom du club/);
    await fill(user, name, 'Club Z');
    await user.click(screen.getByRole('button', { name: 'Enregistrer' }));
    const dialog = await screen.findByRole('dialog');
    await user.click(within(dialog).getByRole('button', { name: 'Confirmer' }));
    expect(await within(dialog).findByText(message)).toBeInTheDocument();
  });

  it('deactivates the club after a confirmation', async () => {
    const setStatus = vi.spyOn(sdk, 'adminControllerSetClubStatus').mockResolvedValue({
      data: { ...empty, disabledAt: '2026-10-07T10:00:00.000Z' },
      error: undefined,
    } as never);
    renderPage(empty);
    await openTab('Accès et suppression');
    await user.click(await screen.findByRole('button', { name: 'Désactiver le club' }));
    const dialog = await screen.findByRole('dialog');
    expect(dialog).toHaveTextContent(/licenciés ne sont pas affectés/);
    await user.click(within(dialog).getByRole('button', { name: 'Désactiver' }));
    expect(setStatus).toHaveBeenCalledWith({ path: { id: 'c1' }, body: { active: false } });
  });

  it('blocks the deletion of a club in use, lists why, and offers to deactivate instead', async () => {
    renderPage(busy);
    await openTab('Accès et suppression');
    expect(await screen.findByText('2 membres')).toBeInTheDocument();
    expect(screen.getByText('1 compte Club')).toBeInTheDocument();
    expect(screen.getByText('1 compétition organisée')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Supprimer le club' })).toBeDisabled();
    await user.click(screen.getByRole('button', { name: 'Désactiver à la place' }));
    expect(await screen.findByRole('dialog')).toHaveTextContent('Désactiver ce club');
  });

  it('flags the store-review club and explains instead of deleting or disabling', async () => {
    const remove = vi.spyOn(sdk, 'adminControllerDeleteClub');
    const setStatus = vi.spyOn(sdk, 'adminControllerSetClubStatus');
    renderPage({ ...busy, isStoreReview: true });
    expect(
      await screen.findByText('Compte de validation App Store / Google Play'),
    ).toBeInTheDocument();
    await editClub();
    expect(screen.getByRole('button', { name: 'Enregistrer' })).toBeEnabled();
    await openTab('Accès et suppression');

    await user.click(screen.getByRole('button', { name: 'Supprimer le club' }));
    let dialog = await screen.findByRole('dialog');
    expect(dialog).toHaveTextContent(
      'Ce club est utilisé pour les validations App Store / Google Play : il ne peut pas être supprimé.',
    );
    await user.click(within(dialog).getByRole('button', { name: 'Compris' }));

    await user.click(screen.getByRole('button', { name: 'Désactiver à la place' }));
    dialog = await screen.findByRole('dialog');
    expect(dialog).toHaveTextContent(/il ne peut pas être désactivé/);
    expect(remove).not.toHaveBeenCalled();
    expect(setStatus).not.toHaveBeenCalled();
  });

  it('deletes an empty club after a confirmation and returns to the list', async () => {
    const remove = vi.spyOn(sdk, 'adminControllerDeleteClub').mockResolvedValue({
      data: undefined,
      error: undefined,
      response: new Response(null, { status: 204 }),
    } as never);
    renderPage(empty);
    await openTab('Accès et suppression');
    await user.click(await screen.findByRole('button', { name: 'Supprimer le club' }));
    await user.click(
      within(await screen.findByRole('dialog')).getByRole('button', {
        name: 'Supprimer définitivement',
      }),
    );
    expect(remove).toHaveBeenCalledWith({ path: { id: 'c1' } });
    expect(await screen.findByText('clubs list')).toBeInTheDocument();
  });

  it('shows the counts sent by the server when the club filled up meanwhile', async () => {
    vi.spyOn(sdk, 'adminControllerDeleteClub').mockResolvedValue({
      data: undefined,
      error: {
        statusCode: 409,
        message: "Ce club n'est pas vide : désactivez-le plutôt.",
        memberCount: 1,
        clubAccountCount: 0,
        competitionCount: 0,
        partnershipCount: 2,
        soloTeamCount: 0,
      },
      response: new Response(null, { status: 409 }),
    } as never);
    renderPage(empty);
    await openTab('Accès et suppression');
    await user.click(await screen.findByRole('button', { name: 'Supprimer le club' }));
    const dialog = await screen.findByRole('dialog');
    await user.click(within(dialog).getByRole('button', { name: 'Supprimer définitivement' }));
    expect(await within(dialog).findByText('1 membre')).toBeInTheDocument();
    expect(within(dialog).getByText('2 couples rattachés')).toBeInTheDocument();
  });

  it('links each member to their page and flags disabled ones', async () => {
    renderPage(busy);
    await openTab('Membres');
    expect(await screen.findByRole('link', { name: 'Martin Jeanne' })).toHaveAttribute(
      'href',
      '/users/u1',
    );
    const row = screen.getByRole('link', { name: 'Durand Paul' }).closest('tr') as HTMLElement;
    expect(within(row).getByText('Désactivé')).toBeInTheDocument();
    expect(within(row).getByText('Club')).toBeInTheDocument();
  });
  it('badges a member extra role next to the main role', async () => {
    renderPage(busy);
    await openTab('Membres');
    const row = (await screen.findByRole('link', { name: 'Martin Jeanne' })).closest(
      'tr',
    ) as HTMLElement;
    expect(within(row).getByText('+ Club')).toBeInTheDocument();
    const other = screen.getByRole('link', { name: 'Durand Paul' }).closest('tr') as HTMLElement;
    expect(within(other).queryByText(/^\+ /)).toBeNull();
  });

  it('keeps the delete button for a retry when the server is unreachable', async () => {
    vi.spyOn(sdk, 'adminControllerDeleteClub').mockResolvedValue({
      data: undefined,
      error: new TypeError('Failed to fetch'),
      response: undefined,
    } as never);
    renderPage(empty);
    await openTab('Accès et suppression');
    await user.click(await screen.findByRole('button', { name: 'Supprimer le club' }));
    const dialog = await screen.findByRole('dialog');
    await user.click(within(dialog).getByRole('button', { name: 'Supprimer définitivement' }));
    expect(await within(dialog).findByText(/Serveur injoignable/)).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: 'Supprimer définitivement' })).toBeEnabled();
    expect(within(dialog).queryByRole('button', { name: 'Désactiver à la place' })).toBeNull();
  });

  it('shows only an alert when the history fails to load', async () => {
    vi.spyOn(sdk, 'adminControllerAuditLog').mockResolvedValue({
      data: undefined,
      error: { message: 'boom' },
    } as never);
    renderPage(empty);
    await openTab('Historique');
    expect(await screen.findByText("Impossible de charger l'historique.")).toBeInTheDocument();
    expect(screen.queryByText('Aucune modification admin.')).toBeNull();
  });

  it('disables « Lier un membre » on a disabled club', async () => {
    renderPage({ ...empty, disabledAt: '2026-10-07T10:00:00.000Z' });
    await openTab('Membres');
    const button = await screen.findByRole('button', { name: 'Lier un membre' });
    expect(button).toBeDisabled();
    expect(within(button.parentElement as HTMLElement).getByText('Club désactivé')).toBeVisible();
  });

  it('reactivates a disabled club that still has members', async () => {
    const setStatus = vi.spyOn(sdk, 'adminControllerSetClubStatus').mockResolvedValue({
      data: busy,
      error: undefined,
    } as never);
    renderPage({ ...busy, disabledAt: '2026-10-07T10:00:00.000Z' });
    await openTab('Accès et suppression');
    await user.click(await screen.findByRole('button', { name: 'Réactiver le club' }));
    await user.click(
      within(await screen.findByRole('dialog')).getByRole('button', { name: 'Réactiver' }),
    );
    expect(setStatus).toHaveBeenCalledWith({ path: { id: 'c1' }, body: { active: true } });
  });

  // Multi-step flows (search, tick, review, confirm, result): same budget as
  // the other multi-step page suites.
  describe('Lier un membre', { timeout: 15_000 }, () => {
    // Mantine keeps notifications in a module-level store.
    afterEach(() => act(() => notifications.clean()));

    const candidate = (o: object) => ({
      id: 'u9',
      email: 'anna@x.fr',
      firstName: 'Anna',
      lastName: 'Petit',
      role: 'LICENSEE',
      extraRoles: [],
      roles: ['LICENSEE'],
      clubId: null,
      clubName: null,
      category: null,
      ageGroup: null,
      licenseStatus: null,
      createdAt: '2026-09-01T00:00:00.000Z',
      disabledAt: null,
      ...o,
    });
    const search = (...users: object[]) =>
      vi.spyOn(sdk, 'adminControllerListUsers').mockResolvedValue({
        data: { data: users, meta: { total: users.length, skip: 0, take: 20, hasMore: false } },
        error: undefined,
      } as never);
    const openSearch = async (term = 'anna') => {
      await openTab('Membres');
      await user.click(await screen.findByRole('button', { name: 'Lier un membre' }));
      await fill(user, await screen.findByLabelText('Rechercher un utilisateur'), term);
    };

    const patchOk = () =>
      vi.spyOn(sdk, 'adminControllerUpdateUser').mockResolvedValue({
        data: { id: 'u9' },
        error: undefined,
      } as never);
    const tick = async (name: string) =>
      user.click(await screen.findByRole('checkbox', { name: `Sélectionner ${name}` }));

    it('reviews the selection once, then links the account', async () => {
      const list = search(candidate({}));
      const patch = patchOk();
      renderPage(empty);
      await openSearch();
      expect(await screen.findByText('anna@x.fr')).toBeInTheDocument();
      expect(screen.getByText('Sans club')).toBeInTheDocument();
      // The table is the users list: shown at once, then searched.
      expect(list).toHaveBeenCalledWith({ query: { skip: 0, take: 20 } });
      await vi.waitFor(() =>
        expect(list).toHaveBeenLastCalledWith({ query: { search: 'anna', skip: 0, take: 20 } }),
      );
      expect(screen.getByRole('button', { name: 'Ajouter' })).toBeDisabled();

      await tick('Anna Petit');
      expect(screen.getByText('1 compte sélectionné')).toBeInTheDocument();
      await user.click(screen.getByRole('button', { name: 'Ajouter 1 compte' }));
      expect(await screen.findByText('Ajouter 1 compte à Club A :')).toBeInTheDocument();
      expect(patch).not.toHaveBeenCalled();

      await user.click(screen.getByRole('button', { name: 'Confirmer' }));
      expect(patch).toHaveBeenCalledWith({ path: { id: 'u9' }, body: { clubId: 'c1' } });
      expect((await screen.findAllByText('1 membre ajouté')).length).toBeGreaterThan(0);
      expect(screen.getByText('Ajouté')).toBeInTheDocument();
    });

    it('keeps the selection across searches and links every account in one go', async () => {
      const list = search(candidate({}));
      const patch = patchOk();
      renderPage(empty);
      await openSearch();
      await tick('Anna Petit');

      list.mockResolvedValue({
        data: {
          data: [candidate({ id: 'u8', firstName: 'Léo', lastName: 'Roux', email: 'leo@x.fr' })],
          meta: { total: 1, skip: 0, take: 20, hasMore: false },
        },
        error: undefined,
      } as never);
      await fill(user, screen.getByLabelText('Rechercher un utilisateur'), 'roux');
      expect(await screen.findByText('leo@x.fr')).toBeInTheDocument();
      expect(screen.queryByText('anna@x.fr')).toBeNull();
      await tick('Léo Roux');

      expect(screen.getByText('2 comptes sélectionnés')).toBeInTheDocument();
      expect(screen.getByText('Anna Petit')).toBeInTheDocument();
      await user.click(screen.getByRole('button', { name: 'Ajouter 2 comptes' }));
      await user.click(await screen.findByRole('button', { name: 'Confirmer' }));

      expect(patch).toHaveBeenCalledTimes(2);
      expect(patch).toHaveBeenNthCalledWith(1, { path: { id: 'u9' }, body: { clubId: 'c1' } });
      expect(patch).toHaveBeenNthCalledWith(2, { path: { id: 'u8' }, body: { clubId: 'c1' } });
      expect((await screen.findAllByText('2 membres ajoutés')).length).toBeGreaterThan(0);
    });

    it('unticks an account from the selection summary', async () => {
      search(candidate({}));
      renderPage(empty);
      await openSearch();
      await tick('Anna Petit');
      await user.click(screen.getByRole('button', { name: 'Retirer Anna Petit' }));
      expect(screen.queryByText('1 compte sélectionné')).toBeNull();
      expect(screen.getByRole('checkbox', { name: 'Sélectionner Anna Petit' })).not.toBeChecked();
    });

    it('reports each refused account without cancelling the others, then retries them', async () => {
      search(
        candidate({}),
        candidate({ id: 'u8', firstName: 'Léo', lastName: 'Roux', email: 'leo@x.fr' }),
      );
      const patch = vi
        .spyOn(sdk, 'adminControllerUpdateUser')
        .mockResolvedValueOnce({
          data: undefined,
          error: { message: 'Ce compte est désactivé.' },
          response: new Response(null, { status: 400 }),
        } as never)
        .mockResolvedValueOnce({ data: { id: 'u8' }, error: undefined } as never);
      renderPage(empty);
      await openSearch();
      await tick('Anna Petit');
      await tick('Léo Roux');
      await user.click(screen.getByRole('button', { name: 'Ajouter 2 comptes' }));
      await user.click(await screen.findByRole('button', { name: 'Confirmer' }));

      expect(await screen.findByText('Ce compte est désactivé.')).toBeInTheDocument();
      expect(patch).toHaveBeenCalledTimes(2);
      expect(screen.getByText('Refusé')).toBeInTheDocument();
      expect(screen.getByText('Ajouté')).toBeInTheDocument();
      expect(screen.getAllByText('1 membre ajouté, 1 refusé').length).toBeGreaterThan(0);

      await user.click(screen.getByRole('button', { name: 'Revenir aux refusés' }));
      expect(await screen.findByText('1 compte sélectionné')).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Retirer Anna Petit' })).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'Retirer Léo Roux' })).toBeNull();
    });

    it('warns in the review before moving a user out of another club', async () => {
      search(candidate({ clubId: 'c2', clubName: 'Club B' }));
      const patch = patchOk();
      renderPage(empty);
      await openSearch();
      expect(await screen.findByText('Club B')).toBeInTheDocument();
      await tick('Anna Petit');
      await user.click(screen.getByRole('button', { name: 'Ajouter 1 compte' }));
      expect(await screen.findByText('Anna Petit quitte Club B pour Club A')).toBeInTheDocument();
      expect(screen.queryByText(/gestionnaire/)).toBeNull();
      await user.click(screen.getByRole('button', { name: 'Confirmer' }));
      expect(patch).toHaveBeenCalledWith({ path: { id: 'u9' }, body: { clubId: 'c1' } });
    });

    it('shows the role badges of each result', async () => {
      search(candidate({ role: 'STAFF', extraRoles: ['CLUB'] }));
      renderPage(empty);
      await openSearch();
      const row = (await screen.findByText('anna@x.fr')).closest('tr') as HTMLElement;
      expect(within(row).getByText('Staff')).toBeInTheDocument();
      expect(within(row).getByText('+ Club')).toBeInTheDocument();
    });

    it('warns that a CLUB-role holder becomes the manager, even without a club', async () => {
      search(candidate({ extraRoles: ['CLUB'], roles: ['LICENSEE', 'CLUB'] }));
      renderPage(empty);
      await openSearch();
      await tick('Anna Petit');
      await user.click(screen.getByRole('button', { name: 'Ajouter 1 compte' }));
      expect(
        await screen.findByText('Anna Petit deviendra gestionnaire de Club A'),
      ).toBeInTheDocument();
      expect(screen.queryByText(/quitte/)).toBeNull();
    });

    it('mentions both the manager role and the club left', async () => {
      search(candidate({ role: 'CLUB', clubId: 'c2', clubName: 'Club B' }));
      renderPage(empty);
      await openSearch();
      await tick('Anna Petit');
      await user.click(screen.getByRole('button', { name: 'Ajouter 1 compte' }));
      expect(
        await screen.findByText('Anna Petit deviendra gestionnaire de Club A'),
      ).toBeInTheDocument();
      expect(screen.getByText('Anna Petit quitte Club B pour Club A')).toBeInTheDocument();
    });

    it('does not warn for a legacy user whose club name is this club (any case)', async () => {
      search(candidate({ clubId: null, clubName: 'club a' }));
      renderPage(empty);
      await openSearch();
      await tick('Anna Petit');
      await user.click(screen.getByRole('button', { name: 'Ajouter 1 compte' }));
      expect(await screen.findByText('Ajouter 1 compte à Club A :')).toBeInTheDocument();
      expect(screen.queryByText(/quitte/)).toBeNull();
    });

    it('keeps the selection across pages and ticks a whole page at once', async () => {
      const list = vi.spyOn(sdk, 'adminControllerListUsers').mockResolvedValue({
        data: {
          data: [
            candidate({}),
            candidate({ id: 'u8', firstName: 'Léo', lastName: 'Roux', email: 'leo@x.fr' }),
            candidate({
              id: 'u1',
              firstName: 'Max',
              lastName: 'Dupont',
              email: 'max@x.fr',
              clubId: 'c1',
            }),
          ],
          meta: { total: 25, skip: 0, take: 20, hasMore: true },
        },
        error: undefined,
      } as never);
      renderPage(empty);
      await openTab('Membres');
      await user.click(await screen.findByRole('button', { name: 'Lier un membre' }));
      await tick('Anna Petit');

      list.mockResolvedValue({
        data: {
          data: [candidate({ id: 'u7', firstName: 'Zoé', lastName: 'Blanc', email: 'zoe@x.fr' })],
          meta: { total: 25, skip: 20, take: 20, hasMore: false },
        },
        error: undefined,
      } as never);
      await user.click(screen.getByRole('button', { name: '2' }));
      expect(await screen.findByText('zoe@x.fr')).toBeInTheDocument();
      expect(list).toHaveBeenLastCalledWith({ query: { skip: 20, take: 20 } });
      await user.click(screen.getByRole('checkbox', { name: 'Tout sélectionner sur la page' }));
      expect(screen.getByText('2 comptes sélectionnés')).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Retirer Anna Petit' })).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Retirer Zoé Blanc' })).toBeInTheDocument();
    });

    it('ticks only the selectable rows of the page, never a member', async () => {
      search(
        candidate({}),
        candidate({
          id: 'u1',
          firstName: 'Max',
          lastName: 'Dupont',
          email: 'max@x.fr',
          clubId: 'c1',
        }),
      );
      renderPage(empty);
      await openTab('Membres');
      await user.click(await screen.findByRole('button', { name: 'Lier un membre' }));
      await screen.findByText('anna@x.fr');
      const all = screen.getByRole('checkbox', { name: 'Tout sélectionner sur la page' });
      await user.click(all);
      expect(all).toBeChecked();
      expect(screen.getByText('1 compte sélectionné')).toBeInTheDocument();
      expect(screen.getByRole('checkbox', { name: 'Max Dupont : déjà membre' })).toBeDisabled();
      await user.click(all);
      expect(screen.queryByText('1 compte sélectionné')).toBeNull();
    });

    it('filters the list with the operators of the users list, without leaving the club', async () => {
      const list = search(candidate({}));
      renderPage(empty);
      await openTab('Membres');
      await user.click(await screen.findByRole('button', { name: 'Lier un membre' }));
      await screen.findByText('anna@x.fr');
      await user.click(screen.getByRole('button', { name: /^Filtrer : Club/ }));
      await user.click(screen.getByRole('textbox', { name: 'Opérateur : Club' }));
      await user.click(screen.getByRole('option', { name: 'est vide' }));
      await user.click(screen.getByRole('button', { name: 'Appliquer le filtre : Club' }));
      await vi.waitFor(() =>
        expect(list).toHaveBeenLastCalledWith({
          query: { filters: JSON.stringify([{ field: 'club', op: 'isEmpty' }]), skip: 0, take: 20 },
        }),
      );
      expect(screen.getByRole('group', { name: 'Filtres actifs' })).toHaveTextContent(
        'Club est vide',
      );
    });

    it('goes back to the selection when the review is cancelled', async () => {
      search(candidate({ clubId: 'c2', clubName: 'Club B' }));
      const patch = vi.spyOn(sdk, 'adminControllerUpdateUser');
      renderPage(empty);
      await openSearch();
      await tick('Anna Petit');
      await user.click(screen.getByRole('button', { name: 'Ajouter 1 compte' }));
      await user.click(await screen.findByRole('button', { name: 'Annuler' }));
      expect(await screen.findByText('anna@x.fr')).toBeInTheDocument();
      expect(screen.getByText('1 compte sélectionné')).toBeInTheDocument();
      expect(patch).not.toHaveBeenCalled();
    });

    it('does not offer a user who already belongs to this club', async () => {
      search(candidate({ id: 'u1', clubId: 'c1', clubName: 'Club A' }));
      renderPage(empty);
      await openSearch();
      expect(await screen.findByText('Déjà membre')).toBeInTheDocument();
      expect(screen.queryByRole('checkbox', { name: 'Sélectionner Anna Petit' })).toBeNull();
      expect(screen.getByRole('checkbox', { name: 'Anna Petit : déjà membre' })).toBeDisabled();
    });

    it('reports an empty or failed list', async () => {
      const list = search();
      renderPage(empty);
      await openTab('Membres');
      await user.click(await screen.findByRole('button', { name: 'Lier un membre' }));
      expect(await screen.findByText('Aucun utilisateur')).toBeInTheDocument();
      list.mockResolvedValue({ data: undefined, error: { message: 'Panne' } } as never);
      await fill(user, screen.getByLabelText('Rechercher un utilisateur'), 'zz');
      expect(await screen.findByText('Panne')).toBeInTheDocument();
    });
  });
});
