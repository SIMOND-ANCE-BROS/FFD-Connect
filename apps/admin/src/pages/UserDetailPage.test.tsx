import { QueryClient } from '@tanstack/react-query';
import { act, screen, waitFor, within } from '@testing-library/react';
import { type UserEvent } from '@testing-library/user-event';
import { Link, Route, Routes } from 'react-router';
import { describe, vi } from 'vitest';
import * as sdk from '../api/generated/sdk.gen';
import {
  createTestQueryClient,
  fill,
  pickOption,
  renderWithProviders,
  setupUser,
} from '../test/render';
import { useSession } from '../session/sessionStore';
import { UserDetailPage } from './UserDetailPage';

const detail = {
  id: 'u1',
  email: 'jeanne@x.fr',
  firstName: 'Jeanne',
  lastName: 'Martin',
  role: 'LICENSEE',
  extraRoles: [],
  roles: ['LICENSEE'],
  clubId: 'c1',
  clubName: 'Club A',
  category: 'Latine',
  ageGroup: 'Adulte',
  licenseStatus: 'ACTIVE',
  createdAt: '2026-09-01T00:00:00.000Z',
  updatedAt: '2026-09-02T00:00:00.000Z',
  birthDate: null,
  nationalRanking: 12,
  passportLevelLatin: null,
  passportLevelStandard: null,
  competitionLevel: null,
  competitionLevelLatin: null,
  competitionLevelStandard: null,
  wdsfMin: null,
  wdsfExpiresOn: null,
  licenseNumber: 'L1',
  licenseValidUntil: '2027-08-31T00:00:00.000Z',
  lastLoginAt: null,
  disabledAt: null,
  clubDisabledAt: null,
  createdByAdmin: true,
};

// Every keystroke re-renders the whole Mantine form, which pushed these flows past
// Vitest's 5 s budget under full-suite load (#257). No test here depends on
// per-character input, so text is pasted in one event and actions get no delay.
let user: UserEvent;

function renderPage(route = '/users/u1', queryClient?: QueryClient) {
  return renderWithProviders(
    <Routes>
      <Route path="/users/:id" element={<UserDetailPage />} />
      <Route path="/users" element={<p>users list</p>} />
    </Routes>,
    { route, queryClient },
  );
}

const openTab = async (name: string) => user.click(await screen.findByRole('tab', { name }));
const editBlock = async (title: string) =>
  user.click(await screen.findByRole('button', { name: `Modifier : ${title}` }));
const editRoles = async () => {
  await openTab('Accès au compte');
  await editBlock('Rôles');
};

// Residual explicit timeout (#257): each test drives a whole Mantine form (render,
// async reference data, several full re-renders) and the first one of the file also
// pays the cold render of the Mantine tree. Under a loaded full-suite run that still
// lands around Vitest's 5 s default even with pasted input, so give it headroom
// rather than let the suite flake. A real hang still fails, just later.
describe('UserDetailPage', { timeout: 15_000 }, () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    user = setupUser();
    useSession.getState().setSession({
      accessToken: 'a',
      refreshToken: 'r',
      user: { id: 'admin-1', email: 'a@x.fr', firstName: 'G', lastName: 'S', role: 'ADMIN' },
    });
    vi.spyOn(sdk, 'adminControllerGetUser').mockResolvedValue({
      data: detail,
      error: undefined,
    } as never);
    vi.spyOn(sdk, 'adminControllerClubOptions').mockResolvedValue({
      data: [
        { id: 'c1', name: 'Club A' },
        { id: 'c2', name: 'Club B' },
      ],
      error: undefined,
    } as never);
    vi.spyOn(sdk, 'adminControllerReferenceData').mockResolvedValue({
      data: {
        categories: ['Latin', 'Standard', 'Ten Dance'],
        ageGroups: ['Adulte'],
        competitionLevels: ['Débutant'],
        passportLevels: ['BLANC'],
        roles: ['LICENSEE', 'CLUB', 'STAFF', 'ADMIN'],
      },
      error: undefined,
    } as never);
    vi.spyOn(sdk, 'adminControllerAuditLog').mockResolvedValue({
      data: { data: [], meta: { total: 0, skip: 0, take: 20, hasMore: false } },
      error: undefined,
    } as never);
    vi.spyOn(sdk, 'healthDataAccessLogControllerList').mockResolvedValue({
      data: { data: [], meta: { total: 0, skip: 0, take: 10, hasMore: false } },
      error: undefined,
    } as never);
  });

  it('lists who accessed the health data, names resolved from the user records', async () => {
    const list = vi.spyOn(sdk, 'healthDataAccessLogControllerList').mockResolvedValue({
      data: {
        data: [
          {
            id: 'h1',
            subjectUserId: 'u1',
            actorUserId: 'admin-1',
            actorRole: 'ADMIN',
            action: 'DOWNLOAD',
            resourceType: 'MEDICAL_CERTIFICATE',
            resourceId: 'd1',
            route: 'GET /admin/license-renewals/:id/documents/:docId/file',
            createdAt: '2026-10-07T10:00:00.000Z',
          },
          {
            id: 'h2',
            subjectUserId: 'u1',
            actorUserId: 'u1',
            actorRole: 'OWNER',
            action: 'EXPORT',
            resourceType: 'LICENSE_RENEWAL_REQUEST',
            resourceId: 'r1',
            route: 'GET /users/me/export',
            createdAt: '2026-10-06T10:00:00.000Z',
          },
        ],
        meta: { total: 12, skip: 0, take: 10, hasMore: true },
      },
      error: undefined,
    } as never);
    vi.spyOn(sdk, 'adminControllerGetUser').mockImplementation((({
      path,
    }: {
      path: { id: string };
    }) =>
      Promise.resolve({
        data:
          path.id === 'u1'
            ? detail
            : { ...detail, id: path.id, firstName: 'Gabin', lastName: 'Simond' },
        error: undefined,
      })) as never);
    renderPage();
    await screen.findByRole('tab', { name: 'Historique' });
    expect(list).not.toHaveBeenCalled();
    await openTab('Historique');
    expect(
      await screen.findByRole('heading', { name: 'Qui a consulté ses données de santé' }),
    ).toBeInTheDocument();
    expect(
      await screen.findByText(/Téléchargement \(certificat médical\) par Gabin Simond/),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/Export \(demande de renouvellement\) par la personne elle-même/),
    ).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Voir tout le journal (12)' })).toHaveAttribute(
      'href',
      '/health-data-access-log?subject=u1',
    );
    expect(list).toHaveBeenCalledWith({ query: { subjectUserId: 'u1', skip: 0, take: 10 } });
  });

  it('shows a legacy category instead of a blank select', async () => {
    renderPage();
    await editBlock('Parcours sportif');
    expect(await screen.findByDisplayValue('Latines (valeur historique)')).toBeInTheDocument();
  });

  it('confirms a before → after summary then PATCHes only the changed field', async () => {
    const patch = vi.spyOn(sdk, 'adminControllerUpdateUser').mockResolvedValue({
      data: { ...detail, lastName: 'Durand' },
      error: undefined,
    } as never);
    renderPage();
    await editBlock('Identité et club');
    const lastName = await screen.findByLabelText(/^Nom/);
    await fill(user, lastName, 'Durand');
    await user.click(screen.getByRole('button', { name: /enregistrer/i }));
    const dialog = await screen.findByRole('dialog');
    expect(dialog).toHaveTextContent('Martin');
    expect(dialog).toHaveTextContent('Durand');
    await user.click(screen.getByRole('button', { name: /confirmer/i }));
    expect(patch).toHaveBeenCalledWith({
      path: { id: 'u1' },
      body: { lastName: 'Durand' },
    });
  });

  it('edits the Latin and Standard levels separately, never the legacy single level', async () => {
    vi.spyOn(sdk, 'adminControllerGetUser').mockResolvedValue({
      data: { ...detail, competitionLevelLatin: 'Débutant' },
      error: undefined,
    } as never);
    const patch = vi.spyOn(sdk, 'adminControllerUpdateUser').mockResolvedValue({
      data: { ...detail, competitionLevelLatin: 'Débutant', competitionLevelStandard: 'Débutant' },
      error: undefined,
    } as never);
    renderPage();
    await editBlock('Parcours sportif');
    const standard = await screen.findByLabelText('Niveau Standards', { selector: 'input' });
    expect(screen.getByLabelText('Niveau Latines', { selector: 'input' })).toHaveValue('Débutant');
    await pickOption(user, standard, 'Débutant');
    await user.click(screen.getByRole('button', { name: /enregistrer/i }));
    const dialog = await screen.findByRole('dialog');
    expect(dialog).toHaveTextContent('Niveau Standards');
    await user.click(within(dialog).getByRole('button', { name: /confirmer/i }));
    expect(patch).toHaveBeenCalledWith({
      path: { id: 'u1' },
      body: { competitionLevelStandard: 'Débutant' },
    });
  });

  it('never shows the deprecated single level (#239)', async () => {
    vi.spyOn(sdk, 'adminControllerGetUser').mockResolvedValue({
      data: { ...detail, competitionLevel: 'Avancé' },
      error: undefined,
    } as never);
    renderPage();
    await screen.findByText('Niveau Latines');
    expect(screen.queryByText('Avancé')).not.toBeInTheDocument();
  });

  it('blocks the save when a required name is cleared', async () => {
    const patch = vi.spyOn(sdk, 'adminControllerUpdateUser');
    renderPage();
    await editBlock('Identité et club');
    await user.clear(await screen.findByLabelText(/^Nom/));
    await user.click(screen.getByRole('button', { name: /enregistrer/i }));
    expect(await screen.findByText('Obligatoire')).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(patch).not.toHaveBeenCalled();
  });

  it("disables the role select on the admin's own account", async () => {
    vi.spyOn(sdk, 'adminControllerGetUser').mockResolvedValue({
      data: { ...detail, id: 'admin-1', role: 'ADMIN' },
      error: undefined,
    } as never);
    renderPage();
    await editRoles();
    // Mantine keeps each Select's listbox mounted in jsdom, labelled by the same
    // label, so target the input itself.
    expect(await screen.findByLabelText('Rôle', { selector: 'input' })).toBeDisabled();
  });

  it('offers to resend the invitation to a CLUB account that never logged in', async () => {
    vi.spyOn(sdk, 'adminControllerGetUser').mockResolvedValue({
      data: { ...detail, role: 'CLUB' },
      error: undefined,
    } as never);
    const resend = vi
      .spyOn(sdk, 'adminControllerResendInvitation')
      .mockResolvedValue({ data: { invitationSent: true }, error: undefined } as never);
    renderPage();
    await user.click(await screen.findByRole('button', { name: /renvoyer l'invitation/i }));
    expect(resend).toHaveBeenCalledWith({ path: { id: 'u1' } });
  });

  it('offers the invitation to a licensee who never logged in', async () => {
    const resend = vi
      .spyOn(sdk, 'adminControllerResendInvitation')
      .mockResolvedValue({ data: { invitationSent: true }, error: undefined } as never);
    renderPage();
    await user.click(await screen.findByRole('button', { name: /renvoyer l'invitation/i }));
    expect(resend).toHaveBeenCalledWith({ path: { id: 'u1' } });
  });

  it.each([
    ['an ADMIN account', { role: 'ADMIN', roles: ['ADMIN'] }],
    [
      'an account whose extra role is ADMIN',
      { extraRoles: ['ADMIN'], roles: ['LICENSEE', 'ADMIN'] },
    ],
    ['a disabled account', { disabledAt: '2026-10-01T10:00:00.000Z' }],
    ['a self-registered account', { createdByAdmin: false }],
    [
      'a CLUB account of a disabled club',
      { role: 'CLUB', clubDisabledAt: '2026-10-01T10:00:00.000Z' },
    ],
  ])('hides the resend button for %s', async (_label, patch) => {
    vi.spyOn(sdk, 'adminControllerGetUser').mockResolvedValue({
      data: { ...detail, ...patch },
      error: undefined,
    } as never);
    renderPage();
    expect(await screen.findByText(/Dernière connexion/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /renvoyer l'invitation/i })).toBeNull();
  });

  it('hides the resend button for a CLUB account that has logged in', async () => {
    vi.spyOn(sdk, 'adminControllerGetUser').mockResolvedValue({
      data: { ...detail, role: 'CLUB', lastLoginAt: '2026-10-01T10:00:00.000Z' },
      error: undefined,
    } as never);
    renderPage();
    expect(await screen.findByText(/01\/10\/2026/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /renvoyer l'invitation/i })).toBeNull();
  });

  it('edits the email in place and shows the updated card (#672)', async () => {
    const patch = vi.spyOn(sdk, 'adminControllerUpdateUserIdentifiers').mockResolvedValue({
      data: { user: { ...detail, email: 'new@x.fr' }, previousEmailNotified: true },
      error: undefined,
    } as never);
    renderPage();
    await user.click(await screen.findByRole('button', { name: /modifier l'email/i }));
    await fill(user, screen.getByLabelText('Email'), 'new@x.fr');
    await user.keyboard('{Enter}');
    const dialog = await screen.findByRole('dialog');
    await user.click(within(dialog).getByRole('button', { name: "Changer l'email" }));
    expect(patch).toHaveBeenCalledWith({ path: { id: 'u1' }, body: { email: 'new@x.fr' } });
    expect(
      await screen.findByRole('button', { name: /modifier l'email \(new@x\.fr\)/i }),
    ).toBeInTheDocument();
  });

  it('edits the licence number in place (#672)', async () => {
    const patch = vi.spyOn(sdk, 'adminControllerUpdateUserIdentifiers').mockResolvedValue({
      data: { user: { ...detail, licenseNumber: 'L2' }, previousEmailNotified: null },
      error: undefined,
    } as never);
    renderPage();
    await user.click(await screen.findByRole('button', { name: /modifier le numéro de licence/i }));
    await fill(user, screen.getByLabelText('Licence'), 'L2');
    await user.click(screen.getByRole('button', { name: 'Enregistrer (Licence)' }));
    expect(patch).toHaveBeenCalledWith({ path: { id: 'u1' }, body: { licenseNumber: 'L2' } });
    expect(await screen.findByText(/L2 \(jusqu'au/)).toBeInTheDocument();
  });

  it("does not offer to edit the admin's own identifiers", async () => {
    vi.spyOn(sdk, 'adminControllerGetUser').mockResolvedValue({
      data: { ...detail, id: 'admin-1', role: 'ADMIN' },
      error: undefined,
    } as never);
    renderPage();
    expect(await screen.findByText(/Dernière connexion/)).toBeInTheDocument();
    expect(screen.getByText(/Email : jeanne@x\.fr/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /modifier l'email/i })).toBeNull();
    expect(screen.queryByRole('button', { name: /modifier le numéro de licence/i })).toBeNull();
  });

  it('shows an unrecorded last login as "inconnue", not "jamais"', async () => {
    renderPage();
    expect((await screen.findByText('Dernière connexion')).nextSibling).toHaveTextContent(
      'Inconnue',
    );
    expect(screen.queryByText(/jamais/)).toBeNull();
  });

  it('deactivates after a confirmation, then shows the banner', async () => {
    const setStatus = vi.spyOn(sdk, 'adminControllerSetUserStatus').mockResolvedValue({
      data: { ...detail, disabledAt: '2026-10-07T10:00:00.000Z' },
      error: undefined,
    } as never);
    renderPage();
    await openTab('Accès au compte');
    await user.click(await screen.findByRole('button', { name: 'Désactiver' }));
    const dialog = await screen.findByRole('dialog');
    expect(dialog).toHaveTextContent(/déconnecté immédiatement/);
    await user.click(within(dialog).getByRole('button', { name: 'Désactiver' }));
    expect(setStatus).toHaveBeenCalledWith({ path: { id: 'u1' }, body: { active: false } });
    expect(await screen.findByText('Compte désactivé')).toBeInTheDocument();
  });

  it('reactivates a disabled account', async () => {
    vi.spyOn(sdk, 'adminControllerGetUser').mockResolvedValue({
      data: { ...detail, disabledAt: '2026-10-01T10:00:00.000Z' },
      error: undefined,
    } as never);
    const setStatus = vi.spyOn(sdk, 'adminControllerSetUserStatus').mockResolvedValue({
      data: detail,
      error: undefined,
    } as never);
    renderPage();
    await openTab('Accès au compte');
    await user.click(await screen.findByRole('button', { name: 'Réactiver' }));
    await user.click(
      within(await screen.findByRole('dialog')).getByRole('button', { name: 'Réactiver' }),
    );
    expect(setStatus).toHaveBeenCalledWith({ path: { id: 'u1' }, body: { active: true } });
    await waitFor(() => expect(screen.queryByText('Compte désactivé')).toBeNull());
  });

  it('explains that a CLUB account of a disabled club cannot log in', async () => {
    vi.spyOn(sdk, 'adminControllerGetUser').mockResolvedValue({
      data: { ...detail, role: 'CLUB', clubDisabledAt: '2026-10-01T10:00:00.000Z' },
      error: undefined,
    } as never);
    renderPage();
    expect(await screen.findByText('Club désactivé')).toBeInTheDocument();
  });

  it('deletes only once the typed email matches, whatever its case, then returns to the list', async () => {
    const remove = vi.spyOn(sdk, 'adminControllerDeleteUser').mockResolvedValue({
      data: undefined,
      error: undefined,
      response: new Response(null, { status: 204 }),
    } as never);
    renderPage();
    await openTab('Accès au compte');
    await user.click(await screen.findByRole('button', { name: 'Supprimer le compte' }));
    const dialog = await screen.findByRole('dialog');
    const confirm = within(dialog).getByRole('button', { name: 'Supprimer définitivement' });
    expect(confirm).toBeDisabled();
    await fill(user, within(dialog).getByLabelText(/recopiez l'email/i), 'jeanne@x.f');
    expect(confirm).toBeDisabled();
    await fill(user, within(dialog).getByLabelText(/recopiez l'email/i), ' JEANNE@x.fr ');
    expect(confirm).toBeEnabled();
    await user.click(confirm);
    expect(remove).toHaveBeenCalledWith({
      path: { id: 'u1' },
      body: { confirmEmail: 'JEANNE@x.fr' },
    });
    expect(await screen.findByText('users list')).toBeInTheDocument();
  });

  it('keeps the dialog open with the server message when the deletion is refused', async () => {
    vi.spyOn(sdk, 'adminControllerDeleteUser').mockResolvedValue({
      data: undefined,
      error: { message: "L'email saisi ne correspond pas au compte" },
      response: new Response(null, { status: 400 }),
    } as never);
    renderPage();
    await openTab('Accès au compte');
    await user.click(await screen.findByRole('button', { name: 'Supprimer le compte' }));
    const dialog = await screen.findByRole('dialog');
    await fill(user, within(dialog).getByLabelText(/recopiez l'email/i), 'jeanne@x.fr');
    await user.click(within(dialog).getByRole('button', { name: 'Supprimer définitivement' }));
    expect(
      await within(dialog).findByText("L'email saisi ne correspond pas au compte"),
    ).toBeInTheDocument();
  });

  it("hides the status and delete actions on the admin's own account", async () => {
    vi.spyOn(sdk, 'adminControllerGetUser').mockResolvedValue({
      data: { ...detail, id: 'admin-1', role: 'ADMIN' },
      error: undefined,
    } as never);
    renderPage();
    await openTab('Accès au compte');
    expect(await screen.findByText(/votre propre compte/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Désactiver' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Supprimer le compte' })).toBeNull();
  });

  it('shows a French unavailable message on a network failure during deletion', async () => {
    vi.spyOn(sdk, 'adminControllerDeleteUser').mockResolvedValue({
      data: undefined,
      error: new TypeError('Failed to fetch'),
      response: undefined,
    } as never);
    renderPage();
    await openTab('Accès au compte');
    await user.click(await screen.findByRole('button', { name: 'Supprimer le compte' }));
    const dialog = await screen.findByRole('dialog');
    await fill(user, within(dialog).getByLabelText(/recopiez l'email/i), 'jeanne@x.fr');
    await user.click(within(dialog).getByRole('button', { name: 'Supprimer définitivement' }));
    expect(
      await within(dialog).findByText('Serveur injoignable, réessayez dans un instant.'),
    ).toBeInTheDocument();
  });

  it('invalidates the users list after a deletion and after a status change', async () => {
    const invalidate = vi.spyOn(QueryClient.prototype, 'invalidateQueries');
    vi.spyOn(sdk, 'adminControllerSetUserStatus').mockResolvedValue({
      data: { ...detail, disabledAt: '2026-10-07T10:00:00.000Z' },
      error: undefined,
    } as never);
    vi.spyOn(sdk, 'adminControllerDeleteUser').mockResolvedValue({
      data: undefined,
      error: undefined,
      response: new Response(null, { status: 204 }),
    } as never);
    renderPage();
    await openTab('Accès au compte');
    await user.click(await screen.findByRole('button', { name: 'Désactiver' }));
    await user.click(
      within(await screen.findByRole('dialog')).getByRole('button', { name: 'Désactiver' }),
    );
    await screen.findByText('Compte désactivé');
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ['admin', 'users'] });
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    invalidate.mockClear();
    await user.click(screen.getByRole('button', { name: 'Supprimer le compte' }));
    const dialog = await screen.findByRole('dialog');
    await fill(user, within(dialog).getByLabelText(/recopiez l'email/i), 'jeanne@x.fr');
    await user.click(within(dialog).getByRole('button', { name: 'Supprimer définitivement' }));
    await screen.findByText('users list');
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ['admin', 'users'] });
  });

  describe('store-review account', () => {
    beforeEach(() => {
      vi.spyOn(sdk, 'adminControllerGetUser').mockResolvedValue({
        data: { ...detail, isStoreReview: true },
        error: undefined,
      } as never);
    });

    it('flags the account and keeps the edit form', async () => {
      renderPage();
      expect(
        await screen.findByText('Compte de validation App Store / Google Play'),
      ).toBeInTheDocument();
      await editBlock('Identité et club');
      expect(screen.getByRole('button', { name: /enregistrer/i })).toBeEnabled();
    });

    it('explains instead of deleting', async () => {
      const remove = vi.spyOn(sdk, 'adminControllerDeleteUser');
      renderPage();
      await openTab('Accès au compte');
      await user.click(await screen.findByRole('button', { name: 'Supprimer le compte' }));
      const dialog = await screen.findByRole('dialog');
      expect(dialog).toHaveTextContent(
        'Ce compte est utilisé pour les validations App Store / Google Play : il ne peut pas être supprimé.',
      );
      expect(within(dialog).queryByLabelText(/recopiez l'email/i)).toBeNull();
      await user.click(within(dialog).getByRole('button', { name: 'Compris' }));
      expect(remove).not.toHaveBeenCalled();
    });

    it('explains instead of disabling', async () => {
      const setStatus = vi.spyOn(sdk, 'adminControllerSetUserStatus');
      renderPage();
      await openTab('Accès au compte');
      await user.click(await screen.findByRole('button', { name: 'Désactiver' }));
      const dialog = await screen.findByRole('dialog');
      expect(dialog).toHaveTextContent(/il ne peut pas être désactivé/);
      expect(within(dialog).queryByRole('button', { name: 'Désactiver' })).toBeNull();
      expect(setStatus).not.toHaveBeenCalled();
    });

    it('still lets a disabled store-review account be reactivated', async () => {
      vi.spyOn(sdk, 'adminControllerGetUser').mockResolvedValue({
        data: { ...detail, isStoreReview: true, disabledAt: '2026-10-01T10:00:00.000Z' },
        error: undefined,
      } as never);
      const setStatus = vi.spyOn(sdk, 'adminControllerSetUserStatus').mockResolvedValue({
        data: { ...detail, isStoreReview: true },
        error: undefined,
      } as never);
      renderPage();
      await openTab('Accès au compte');
      await user.click(await screen.findByRole('button', { name: 'Réactiver' }));
      await user.click(
        within(await screen.findByRole('dialog')).getByRole('button', { name: 'Réactiver' }),
      );
      expect(setStatus).toHaveBeenCalledWith({ path: { id: 'u1' }, body: { active: true } });
    });

    it('shows the store-review message when the API refuses a deletion with a bare 403', async () => {
      vi.spyOn(sdk, 'adminControllerGetUser').mockResolvedValue({
        data: { ...detail, isStoreReview: false },
        error: undefined,
      } as never);
      vi.spyOn(sdk, 'adminControllerDeleteUser').mockResolvedValue({
        data: undefined,
        error: {
          statusCode: 403,
          message:
            'Ce compte est utilisé pour les validations App Store / Google Play : il ne peut pas être supprimé.',
        },
        response: new Response(null, { status: 403 }),
      } as never);
      renderPage();
      await openTab('Accès au compte');
      await user.click(await screen.findByRole('button', { name: 'Supprimer le compte' }));
      const dialog = await screen.findByRole('dialog');
      await fill(user, within(dialog).getByLabelText(/recopiez l'email/i), 'jeanne@x.fr');
      await user.click(within(dialog).getByRole('button', { name: 'Supprimer définitivement' }));
      expect(await within(dialog).findByText(/il ne peut pas être supprimé/)).toBeInTheDocument();
    });
  });

  it('saves extra roles after the confirmation', async () => {
    const patch = vi.spyOn(sdk, 'adminControllerUpdateUser').mockResolvedValue({
      data: { ...detail, extraRoles: ['CLUB'], roles: ['LICENSEE', 'CLUB'] },
      error: undefined,
    } as never);
    renderPage();
    await editRoles();
    await user.click(await screen.findByRole('checkbox', { name: 'Club' }));
    await user.click(screen.getByRole('button', { name: /enregistrer/i }));
    const dialog = await screen.findByRole('dialog');
    expect(dialog).toHaveTextContent('Rôles supplémentaires');
    await user.click(screen.getByRole('button', { name: /confirmer/i }));
    expect(patch).toHaveBeenCalledWith({ path: { id: 'u1' }, body: { extraRoles: ['CLUB'] } });
  });

  it('does not offer the main role as an extra role', async () => {
    renderPage();
    await editRoles();
    await screen.findByRole('checkbox', { name: 'Club' });
    expect(screen.queryByRole('checkbox', { name: 'Licencié' })).not.toBeInTheDocument();
  });

  it("locks the admin's own ADMIN extra role", async () => {
    vi.spyOn(sdk, 'adminControllerGetUser').mockResolvedValue({
      data: {
        ...detail,
        id: 'admin-1',
        role: 'LICENSEE',
        extraRoles: ['ADMIN'],
        roles: ['LICENSEE', 'ADMIN'],
      },
      error: undefined,
    } as never);
    renderPage();
    await editRoles();
    expect(await screen.findByRole('checkbox', { name: 'Admin' })).toBeDisabled();
    expect(screen.getByRole('checkbox', { name: 'Club' })).toBeEnabled();
  });

  describe('read first, edited block by block (#1420)', () => {
    it('opens without any field, then edits one block only and focuses its first field', async () => {
      renderPage();
      await screen.findByRole('heading', { name: 'Identité et club' });
      expect(screen.queryByRole('textbox')).toBeNull();
      await editBlock('Identité et club');
      expect(screen.getByLabelText(/^Prénom/)).toHaveFocus();
      expect(screen.queryByLabelText('Niveau Latines', { selector: 'input' })).toBeNull();
    });

    it('drops the draft on « Annuler » and hands the focus back', async () => {
      const patch = vi.spyOn(sdk, 'adminControllerUpdateUser');
      renderPage();
      await editBlock('Identité et club');
      await fill(user, screen.getByLabelText(/^Nom/), 'Durand');
      await user.click(screen.getByRole('button', { name: 'Annuler' }));
      const edit = screen.getByRole('button', { name: 'Modifier : Identité et club' });
      expect(edit).toHaveFocus();
      await user.click(edit);
      expect(screen.getByLabelText(/^Nom/)).toHaveValue('Martin');
      expect(patch).not.toHaveBeenCalled();
    });

    it('goes back to reading when nothing changed, and once saved', async () => {
      vi.spyOn(sdk, 'adminControllerUpdateUser').mockResolvedValue({
        data: { ...detail, lastName: 'Durand' },
        error: undefined,
      } as never);
      renderPage();
      await editBlock('Identité et club');
      await user.click(screen.getByRole('button', { name: 'Enregistrer' }));
      expect(screen.queryByRole('dialog')).toBeNull();
      await editBlock('Identité et club');
      await fill(user, screen.getByLabelText(/^Nom/), 'Durand');
      await user.click(screen.getByRole('button', { name: 'Enregistrer' }));
      await user.click(await screen.findByRole('button', { name: 'Confirmer' }));
      expect(await screen.findByRole('heading', { name: 'Jeanne Durand' })).toBeInTheDocument();
      expect(screen.queryByRole('textbox')).toBeNull();
    });

    it('keeps the draft of a block while another one is saved', async () => {
      const patch = vi.spyOn(sdk, 'adminControllerUpdateUser').mockResolvedValue({
        data: { ...detail, lastName: 'Durand' },
        error: undefined,
      } as never);
      renderPage();
      await editBlock('Parcours sportif');
      await pickOption(
        user,
        screen.getByLabelText('Niveau Standards', { selector: 'input' }),
        'Débutant',
      );
      await editBlock('Identité et club');
      const block = screen.getByRole('region', { name: 'Identité et club' });
      await fill(user, within(block).getByLabelText(/^Nom/), 'Durand');
      await user.click(within(block).getByRole('button', { name: 'Enregistrer' }));
      await user.click(await screen.findByRole('button', { name: 'Confirmer' }));
      await screen.findByRole('heading', { name: 'Jeanne Durand' });
      expect(patch).toHaveBeenLastCalledWith({ path: { id: 'u1' }, body: { lastName: 'Durand' } });
      await user.click(screen.getByRole('button', { name: 'Enregistrer' }));
      await user.click(await screen.findByRole('button', { name: 'Confirmer' }));
      // Never the old name again: only what this block changed.
      expect(patch).toHaveBeenLastCalledWith({
        path: { id: 'u1' },
        body: { competitionLevelStandard: 'Débutant' },
      });
    });

    it('keeps the draft and says why when the save is refused', async () => {
      vi.spyOn(sdk, 'adminControllerUpdateUser').mockResolvedValue({
        data: undefined,
        error: { message: 'Club introuvable' },
        response: new Response(null, { status: 400 }),
      } as never);
      renderPage();
      await editBlock('Identité et club');
      await fill(user, screen.getByLabelText(/^Nom/), 'Durand');
      await user.click(screen.getByRole('button', { name: 'Enregistrer' }));
      const dialog = await screen.findByRole('dialog');
      await user.click(within(dialog).getByRole('button', { name: 'Confirmer' }));
      expect(await within(dialog).findByText('Club introuvable')).toBeInTheDocument();
      await user.click(within(dialog).getByRole('button', { name: 'Annuler' }));
      expect(screen.getByLabelText(/^Nom/)).toHaveValue('Durand');
    });

    it('stays readable, without editing levels, when the choices cannot be loaded', async () => {
      vi.spyOn(sdk, 'adminControllerReferenceData').mockResolvedValue({
        data: undefined,
        error: { message: 'x' },
      } as never);
      renderPage();
      expect(await screen.findByText(/listes de choix n'ont pas pu/)).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Modifier : Parcours sportif' })).toBeDisabled();
      expect(screen.getByRole('button', { name: 'Modifier : Identité et club' })).toBeEnabled();
    });

    it('keeps the dialog open while saving, so that a refusal is seen', async () => {
      let answer: (value: unknown) => void = () => undefined;
      vi.spyOn(sdk, 'adminControllerUpdateUser').mockReturnValue(
        new Promise((resolve) => (answer = resolve)) as never,
      );
      renderPage();
      await editBlock('Identité et club');
      await fill(user, screen.getByLabelText(/^Nom/), 'Durand');
      await user.click(screen.getByRole('button', { name: 'Enregistrer' }));
      await user.click(await screen.findByRole('button', { name: 'Confirmer' }));
      await user.keyboard('{Escape}');
      expect(screen.getByRole('dialog')).toBeInTheDocument();
      answer({
        data: undefined,
        error: { message: 'Club introuvable' },
        response: new Response(null, { status: 400 }),
      });
      expect(await screen.findByText('Club introuvable')).toBeInTheDocument();
      await user.keyboard('{Escape}');
      expect(screen.queryByRole('dialog')).toBeNull();
    });

    it('keeps the draft when a refresh of the record fails', async () => {
      const queryClient = createTestQueryClient();
      renderPage('/users/u1', queryClient);
      await editBlock('Identité et club');
      await fill(user, screen.getByLabelText(/^Nom/), 'Durand');
      const get = vi.spyOn(sdk, 'adminControllerGetUser').mockResolvedValue({
        data: undefined,
        error: { message: 'x' },
      } as never);
      await act(() => queryClient.invalidateQueries({ queryKey: ['admin', 'user'] }));
      expect(get).toHaveBeenCalled();
      expect(screen.getByLabelText(/^Nom/)).toHaveValue('Durand');
    });

    it('opens the part named in the URL, the first one when it is unknown', async () => {
      const page = renderPage('/users/u1?onglet=acces');
      expect(await screen.findByRole('tab', { name: 'Accès au compte' })).toHaveAttribute(
        'aria-selected',
        'true',
      );
      page.unmount();
      renderPage('/users/u1?onglet=autre');
      expect(await screen.findByRole('tab', { name: 'Profil' })).toHaveAttribute(
        'aria-selected',
        'true',
      );
    });

    it('keeps what is being typed when switching parts', async () => {
      renderPage();
      await editBlock('Identité et club');
      await fill(user, screen.getByLabelText(/^Nom/), 'Durand');
      await openTab('Historique');
      await openTab('Profil');
      expect(screen.getByLabelText(/^Nom/)).toHaveValue('Durand');
    });

    it('drops the draft and the open dialog when another record is opened', async () => {
      vi.spyOn(sdk, 'adminControllerGetUser').mockImplementation((({
        path,
      }: {
        path: { id: string };
      }) => Promise.resolve({ data: { ...detail, id: path.id }, error: undefined })) as never);
      const queryClient = createTestQueryClient();
      renderWithProviders(
        <>
          <Link to="/users/u2">other</Link>
          <Routes>
            <Route path="/users/:id" element={<UserDetailPage />} />
          </Routes>
        </>,
        { route: '/users/u1', queryClient },
      );
      await editBlock('Identité et club');
      await fill(user, screen.getByLabelText(/^Nom/), 'Durand');
      await user.click(screen.getByRole('button', { name: 'Enregistrer' }));
      await screen.findByRole('dialog');
      await user.click(screen.getByRole('link', { name: 'other', hidden: true }));
      await screen.findByRole('button', { name: 'Modifier : Identité et club' });
      expect(screen.queryByRole('dialog')).toBeNull();
      expect(screen.queryByRole('textbox')).toBeNull();
    });

    it('says when the history cannot be loaded', async () => {
      vi.spyOn(sdk, 'adminControllerAuditLog').mockResolvedValue({
        data: undefined,
        error: { message: 'x' },
      } as never);
      renderPage();
      await openTab('Historique');
      expect(await screen.findByText("Impossible de charger l'historique.")).toBeInTheDocument();
    });
  });
});
