import { Notifications } from '@mantine/notifications';
import { screen, waitFor, within } from '@testing-library/react';
import { vi } from 'vitest';
import * as sdk from '../api/generated/sdk.gen';
import { fill, pickOption, renderWithProviders, setupUser } from '../test/render';
import { mockPhoneViewport } from '../test/viewport';
import { AnnouncementsPage } from './AnnouncementsPage';

const ok = (data: unknown) => ({ data, error: undefined }) as never;
const ko = (statusCode: number, message: string) =>
  ({ data: undefined, error: { statusCode, message } }) as never;

const row = {
  id: 'a1',
  title: 'Stage national',
  body: 'Dimanche à 10 h',
  disciplineLabel: 'Danses latines',
  clubName: 'Club de Lyon',
  committeeName: 'Comité Rhône-Alpes',
  competitionTitle: 'Open de Lyon',
  recipientCount: 42,
  pushCount: 30,
  sentByName: 'Ada Admin',
  createdAt: '2026-12-23T09:00:00.000Z',
};
const older = {
  ...row,
  id: 'a2',
  title: 'Bonne saison',
  disciplineLabel: null,
  clubName: null,
  committeeName: null,
  competitionTitle: null,
  pushCount: null,
  sentByName: null,
};

function mockApi({ rows = [row, older] as object[], total = 2, recipientCount = 12 } = {}) {
  vi.spyOn(sdk, 'adminDisciplinesControllerGetCatalog').mockResolvedValue(
    ok({
      domains: [
        {
          code: 'LATINES_STANDARDS',
          label: 'Latines & standards',
          disciplines: [
            { code: 'LATIN', label: 'Danses latines', active: true },
            { code: 'OLD', label: 'Retirée', active: false },
          ],
        },
      ],
    }),
  );
  vi.spyOn(sdk, 'adminControllerClubOptions').mockResolvedValue(
    ok([{ id: 'c1', name: 'Club de Lyon' }]),
  );
  vi.spyOn(sdk, 'adminCommitteesControllerList').mockResolvedValue(
    ok({ committees: [{ id: 'r1', name: 'Comité Rhône-Alpes' }], unattachedClubCount: 0 }),
  );
  vi.spyOn(sdk, 'competitionsControllerFindAll').mockResolvedValue(
    ok({
      data: [
        { id: 'k1', title: 'Open de Lyon', date: '2027-01-10T09:00:00.000Z', status: 'UPCOMING' },
        { id: 'k2', title: 'Open passé', date: '2026-01-10T09:00:00.000Z', status: 'PAST' },
      ],
      meta: { total: 2 },
    }),
  );
  return {
    list: vi
      .spyOn(sdk, 'adminAnnouncementsControllerList')
      .mockResolvedValue(
        ok({ data: rows, meta: { total, skip: 0, take: 20, hasMore: total > 20 } }),
      ),
    count: vi
      .spyOn(sdk, 'adminAnnouncementsControllerCountAudience')
      .mockResolvedValue(ok({ recipientCount })),
  };
}

const renderPage = () =>
  renderWithProviders(
    <>
      <Notifications />
      <AnnouncementsPage />
    </>,
  );

const reviewButton = () => screen.getByRole('button', { name: 'Vérifier et envoyer' });

describe('AnnouncementsPage (#648)', () => {
  beforeEach(() => vi.restoreAllMocks());

  it('lists the past announcements with their target and reach', async () => {
    mockApi();
    renderPage();
    expect(await screen.findByText('Stage national')).toBeInTheDocument();
    expect(
      screen.getByText('Danses latines · Comité Rhône-Alpes · Club de Lyon'),
    ).toBeInTheDocument();
    expect(screen.getByText('Ouvre : Open de Lyon')).toBeInTheDocument();
    expect(screen.getByText('Tous les comptes')).toBeInTheDocument();
    expect(screen.getByText('Compte supprimé')).toBeInTheDocument();
    expect(screen.getByText('2 annonces envoyées')).toBeInTheDocument();
  });

  it('shows the reach, asks for a confirmation, then sends', async () => {
    const user = setupUser();
    const { count } = mockApi();
    const send = vi
      .spyOn(sdk, 'adminAnnouncementsControllerSend')
      .mockResolvedValue(ok({ ...row, recipientCount: 12 }));
    renderPage();
    expect(await screen.findByText('Destinataires : 12 comptes')).toBeInTheDocument();
    expect(reviewButton()).toBeDisabled();

    await fill(user, screen.getByRole('textbox', { name: /Titre/ }), '  Stage ');
    await fill(user, screen.getByRole('textbox', { name: /Message/ }), 'Dimanche');
    await pickOption(user, screen.getByRole('textbox', { name: 'Discipline' }), 'Danses latines');
    await pickOption(user, screen.getByRole('textbox', { name: 'Comité' }), 'Comité Rhône-Alpes');
    await pickOption(user, screen.getByRole('textbox', { name: 'Club' }), 'Club de Lyon');
    await pickOption(
      user,
      screen.getByRole('textbox', { name: 'Compétition à ouvrir' }),
      'Open de Lyon (10/01/2027)',
    );
    await waitFor(() =>
      expect(count).toHaveBeenLastCalledWith({
        query: { disciplineCode: 'LATIN', clubId: 'c1', committeeId: 'r1' },
      }),
    );
    await waitFor(() => expect(reviewButton()).toBeEnabled());
    await user.click(reviewButton());
    const dialog = await screen.findByRole('dialog');
    expect(send).not.toHaveBeenCalled();
    expect(within(dialog).getByText(/12 comptes la recevront/)).toBeInTheDocument();

    await user.click(within(dialog).getByRole('button', { name: 'Envoyer' }));
    expect(await screen.findByText('Annonce envoyée à 12 comptes')).toBeInTheDocument();
    expect(send).toHaveBeenCalledWith({
      body: {
        id: expect.stringMatching(/^[0-9a-f-]{36}$/) as string,
        title: 'Stage',
        body: 'Dimanche',
        disciplineCode: 'LATIN',
        clubId: 'c1',
        committeeId: 'r1',
        competitionId: 'k1',
      },
    });
    expect(screen.getByRole('textbox', { name: /Titre/ })).toHaveValue('');
  });

  it('retries a refused send with the same id, and can be cancelled', async () => {
    const user = setupUser();
    mockApi();
    const send = vi
      .spyOn(sdk, 'adminAnnouncementsControllerSend')
      .mockResolvedValue(ko(409, 'Cette annonce a déjà été envoyée.'));
    renderPage();
    await screen.findByText('Destinataires : 12 comptes');
    await fill(user, screen.getByRole('textbox', { name: /Titre/ }), 'Stage');
    await fill(user, screen.getByRole('textbox', { name: /Message/ }), 'Dimanche');
    await user.click(reviewButton());
    const dialog = await screen.findByRole('dialog');
    await user.click(within(dialog).getByRole('button', { name: 'Envoyer' }));
    expect(
      await within(dialog).findByText('Cette annonce a déjà été envoyée.'),
    ).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: 'Envoyer' }));
    await waitFor(() => expect(send).toHaveBeenCalledTimes(2));
    const ids = send.mock.calls.map(([options]) => options.body.id);
    expect(ids[0]).toBe(ids[1]);
    await user.click(within(dialog).getByRole('button', { name: 'Annuler' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(screen.getByRole('textbox', { name: /Titre/ })).toHaveValue('Stage');
  });

  it('cannot send to nobody, nor when the count fails', async () => {
    const user = setupUser();
    const { count } = mockApi({ rows: [], recipientCount: 0 });
    renderPage();
    expect(
      await screen.findByText('Aucun compte ne correspond à cette cible.'),
    ).toBeInTheDocument();
    expect(await screen.findByText("Aucune annonce n'a été envoyée.")).toBeInTheDocument();
    count.mockResolvedValue(ko(404, 'Club introuvable.'));
    await pickOption(user, screen.getByRole('textbox', { name: 'Club' }), 'Club de Lyon');
    expect(await screen.findByText('Club introuvable.')).toBeInTheDocument();
    expect(reviewButton()).toBeDisabled();
  });

  it('shows cards on a phone and pages the history', async () => {
    mockPhoneViewport();
    const user = setupUser();
    const { list } = mockApi({ rows: [row], total: 25 });
    renderPage();
    expect(await screen.findByText('Stage national')).toBeInTheDocument();
    expect(screen.getByText('Ada Admin')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: '2' }));
    await waitFor(() => expect(list).toHaveBeenLastCalledWith({ query: { skip: 20, take: 20 } }));
  });

  it('says when the history cannot be loaded', async () => {
    const { list } = mockApi();
    list.mockResolvedValue(ko(500, 'Erreur interne'));
    renderPage();
    expect(await screen.findByText('Erreur interne')).toBeInTheDocument();
  });
});
