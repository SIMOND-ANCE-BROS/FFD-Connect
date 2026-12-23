import { Notifications } from '@mantine/notifications';
import { screen, within } from '@testing-library/react';
import { vi } from 'vitest';
import * as sdk from '../api/generated/sdk.gen';
import { renderWithProviders, setupUser } from '../test/render';
import { CommitteesPage } from './CommitteesPage';

const LIST = {
  committees: [
    { id: 'bzh', name: 'Bretagne', parentId: null, clubCount: 1, competitionCount: 0 },
    { id: 'corse', name: 'Corse', parentId: null, clubCount: 0, competitionCount: 0 },
    { id: '35', name: 'Ille-et-Vilaine', parentId: 'bzh', clubCount: 2, competitionCount: 3 },
  ],
  unattachedClubCount: 3,
};
const CLUBS = [
  { id: 'a', name: 'Club A', committeeId: 'bzh' },
  { id: 'b', name: 'Club B', committeeId: null },
  { id: 'c', name: 'Club C', committeeId: '35' },
];

const ok = (data: unknown) => ({ data, error: undefined }) as never;
const refused = (message: string) =>
  ({ data: undefined, error: { message }, response: new Response(null, { status: 409 }) }) as never;

async function setup() {
  const user = setupUser();
  renderWithProviders(
    <>
      <Notifications />
      <CommitteesPage />
    </>,
  );
  await screen.findByRole('heading', { name: 'Bretagne' });
  return user;
}

const click = async (user: ReturnType<typeof setupUser>, name: string) =>
  user.click(await screen.findByRole('button', { name }));

describe('CommitteesPage (#649)', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    vi.spyOn(sdk, 'adminCommitteesControllerList').mockResolvedValue(ok(LIST));
    vi.spyOn(sdk, 'adminCommitteesControllerClubs').mockResolvedValue(ok(CLUBS));
  });

  it('shows departments under their region, and what is left to attach', async () => {
    await setup();
    const region = screen.getByRole('region', { name: 'Bretagne' });
    expect(within(region).getByText('Ille-et-Vilaine')).toBeInTheDocument();
    expect(within(region).getByText('2 clubs · 3 compétitions')).toBeInTheDocument();
    expect(screen.getByText('3 clubs ne sont rattachés à aucun comité.')).toBeInTheDocument();
  });

  it('offers to delete only an empty committee', async () => {
    const remove = vi.spyOn(sdk, 'adminCommitteesControllerDelete').mockResolvedValue(ok(LIST));
    const user = await setup();
    expect(screen.getAllByRole('button', { name: /^Supprimer/ })).toHaveLength(1);
    await click(user, 'Supprimer Corse');
    await click(user, 'Supprimer définitivement');
    expect(await screen.findByText('Comité supprimé')).toBeInTheDocument();
    expect(remove).toHaveBeenCalledWith({ path: { id: 'corse' } });
  });

  it('adds a departmental committee from its region', async () => {
    const post = vi.spyOn(sdk, 'adminCommitteesControllerCreate').mockResolvedValue(ok(LIST));
    const user = await setup();
    await click(user, 'Ajouter un comité départemental à Bretagne');
    await user.type(await screen.findByLabelText(/Nom du comité/), ' Morbihan ');
    await click(user, 'Enregistrer');
    expect(await screen.findByText('Comité ajouté')).toBeInTheDocument();
    expect(post).toHaveBeenCalledWith({ body: { name: 'Morbihan', parentId: 'bzh' } });
  });

  it('keeps a region with departments regional, and shows a refusal', async () => {
    vi.spyOn(sdk, 'adminCommitteesControllerUpdate').mockResolvedValue(
      refused('Un comité porte déjà ce nom'),
    );
    const user = await setup();
    await click(user, 'Modifier Bretagne');
    expect(await screen.findByLabelText('Comité régional de rattachement')).toBeDisabled();
    await click(user, 'Enregistrer');
    expect(await screen.findByText('Un comité porte déjà ce nom')).toBeInTheDocument();
  });

  it('attaches clubs, and says which ones leave another committee', async () => {
    const put = vi.spyOn(sdk, 'adminCommitteesControllerSetClubs').mockResolvedValue(ok(LIST));
    const user = await setup();
    await click(user, 'Clubs de Bretagne');
    await user.click(await screen.findByLabelText('Clubs rattachés'));
    await user.click(await screen.findByRole('option', { name: 'Club B' }));
    expect(screen.queryByText(/ils changeront de comité/)).not.toBeInTheDocument();
    await user.click(screen.getByRole('option', { name: 'Club C' }));
    expect(screen.getByText(/ils changeront de comité : Club C/)).toBeInTheDocument();
    await click(user, 'Enregistrer');
    expect(await screen.findByText('Clubs du comité mis à jour')).toBeInTheDocument();
    expect(put).toHaveBeenCalledWith({
      path: { id: 'bzh' },
      body: { clubIds: ['a', 'b', 'c'] },
    });
  });
});
