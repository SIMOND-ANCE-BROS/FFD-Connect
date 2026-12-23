import { Notifications } from '@mantine/notifications';
import { screen, within } from '@testing-library/react';
import { vi } from 'vitest';
import * as sdk from '../api/generated/sdk.gen';
import { renderWithProviders, setupUser } from '../test/render';
import { DisciplinesPage } from './DisciplinesPage';

const discipline = (id: string, label: string, over = {}) => ({
  id,
  code: id.toUpperCase(),
  label,
  active: true,
  aliases: [id],
  clubCount: 0,
  userCount: 0,
  ...over,
});

const CATALOG = {
  domains: [
    {
      id: 'sport',
      code: 'LATINES_STANDARDS',
      label: 'Latines & standards',
      capabilities: ['COUPLE', 'PASSPORT'],
      disciplines: [
        discipline('latin', 'Danses latines', { clubCount: 2, userCount: 1 }),
        discipline('standard', 'Danses standards', { active: false }),
      ],
    },
    { id: 'rock', code: 'ROCK', label: 'Rock', capabilities: [], disciplines: [] },
  ],
};

const ok = (data: unknown) => ({ data, error: undefined }) as never;
const refused = (message: string) =>
  ({ data: undefined, error: { message }, response: new Response(null, { status: 409 }) }) as never;

async function setup() {
  const user = setupUser();
  renderWithProviders(
    <>
      <Notifications />
      <DisciplinesPage />
    </>,
  );
  await screen.findByRole('heading', { name: 'Latines & standards' });
  return user;
}

const click = async (user: ReturnType<typeof setupUser>, name: string) =>
  user.click(await screen.findByRole('button', { name }));

describe('DisciplinesPage (#1027)', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    vi.spyOn(sdk, 'adminDisciplinesControllerGetCatalog').mockResolvedValue(ok(CATALOG));
  });

  it('shows capabilities, usage and deactivated disciplines', async () => {
    await setup();
    const sport = screen.getByRole('region', { name: 'Latines & standards' });
    expect(within(sport).getByText('Passeport Danse')).toBeInTheDocument();
    expect(within(sport).getByText(/2 clubs, 1 danseur/)).toBeInTheDocument();
    expect(within(sport).getByText('Désactivée')).toBeInTheDocument();
  });

  it('offers to delete only what nothing uses', async () => {
    await setup();
    const names = screen
      .getAllByRole('button', { name: /^Supprimer/ })
      .map((b) => b.getAttribute('aria-label'));
    expect(names).toEqual(['Supprimer Danses standards', 'Supprimer Rock']);
  });

  it('adds a discipline to a domain', async () => {
    const post = vi
      .spyOn(sdk, 'adminDisciplinesControllerCreateDiscipline')
      .mockResolvedValue(ok(CATALOG));
    const user = await setup();
    await click(user, 'Ajouter une discipline à Rock');
    await user.type(await screen.findByLabelText(/Nom de la discipline/), ' Lindy hop ');
    await user.type(screen.getByLabelText('Autres saisies reconnues'), 'Lindy{Enter}');
    await click(user, 'Enregistrer');
    expect(await screen.findByText('Discipline ajoutée')).toBeInTheDocument();
    expect(post).toHaveBeenCalledWith({
      body: { label: 'Lindy hop', aliases: ['Lindy'], domainId: 'rock' },
    });
  });

  it('deactivates a discipline, and shows a refusal in the dialog', async () => {
    const patch = vi
      .spyOn(sdk, 'adminDisciplinesControllerUpdateDiscipline')
      .mockResolvedValue(refused('Il doit garder une discipline active.'));
    const user = await setup();
    await click(user, 'Modifier Danses latines');
    await user.click(await screen.findByRole('switch', { name: /Proposée dans l'app/ }));
    await click(user, 'Enregistrer');
    expect(await screen.findByText('Il doit garder une discipline active.')).toBeInTheDocument();
    expect(patch).toHaveBeenCalledWith({
      path: { id: 'latin' },
      body: { label: 'Danses latines', aliases: ['latin'], active: false },
    });
  });

  it('adds a domain once its name is valid', async () => {
    const post = vi
      .spyOn(sdk, 'adminDisciplinesControllerCreateDomain')
      .mockResolvedValue(ok(CATALOG));
    const user = await setup();
    await click(user, 'Ajouter un domaine');
    await click(user, 'Enregistrer');
    expect(await screen.findByText('Nom trop court')).toBeInTheDocument();
    await user.type(screen.getByLabelText(/Nom du domaine/), 'Danse country');
    await user.click(screen.getByRole('checkbox', { name: 'Équipes et formations' }));
    await click(user, 'Enregistrer');
    expect(await screen.findByText('Domaine ajouté')).toBeInTheDocument();
    expect(post).toHaveBeenCalledWith({
      body: { label: 'Danse country', capabilities: ['TEAM'] },
    });
  });

  it('warns before hiding screens from a domain', async () => {
    const patch = vi
      .spyOn(sdk, 'adminDisciplinesControllerUpdateDomain')
      .mockResolvedValue(ok(CATALOG));
    const user = await setup();
    await click(user, 'Modifier Latines & standards');
    await user.click(await screen.findByRole('checkbox', { name: 'Passeport Danse' }));
    expect(screen.getByText(/ne verront plus : Passeport Danse/)).toBeInTheDocument();
    await click(user, 'Enregistrer');
    expect(await screen.findByText('Domaine modifié')).toBeInTheDocument();
    expect(patch).toHaveBeenCalledWith({
      path: { id: 'sport' },
      body: { label: 'Latines & standards', capabilities: ['COUPLE'] },
    });
  });

  it('moves a domain and a discipline by one rank', async () => {
    const domain = vi
      .spyOn(sdk, 'adminDisciplinesControllerUpdateDomain')
      .mockResolvedValue(refused('Refusé'));
    const item = vi
      .spyOn(sdk, 'adminDisciplinesControllerUpdateDiscipline')
      .mockResolvedValue(ok(CATALOG));
    const user = await setup();
    expect(screen.getByRole('button', { name: 'Monter Latines & standards' })).toBeDisabled();
    await click(user, 'Monter Rock');
    expect(await screen.findByText('Refusé')).toBeInTheDocument();
    expect(domain).toHaveBeenCalledWith({ path: { id: 'rock' }, body: { position: 1 } });
    await click(user, 'Descendre Danses latines');
    expect(await screen.findByText('Ordre mis à jour')).toBeInTheDocument();
    expect(item).toHaveBeenCalledWith({ path: { id: 'latin' }, body: { position: 2 } });
  });

  it('deletes after confirmation, and keeps the dialog on a refusal', async () => {
    const domain = vi
      .spyOn(sdk, 'adminDisciplinesControllerDeleteDomain')
      .mockResolvedValue(ok(CATALOG));
    vi.spyOn(sdk, 'adminDisciplinesControllerDeleteDiscipline').mockResolvedValue(
      refused('Cette discipline est utilisée'),
    );
    const user = await setup();
    await click(user, 'Supprimer Danses standards');
    await click(user, 'Supprimer définitivement');
    expect(await screen.findByText('Cette discipline est utilisée')).toBeInTheDocument();
    await click(user, 'Annuler');
    await click(user, 'Supprimer Rock');
    await click(user, 'Supprimer définitivement');
    expect(await screen.findByText('Suppression effectuée')).toBeInTheDocument();
    expect(domain).toHaveBeenCalledWith({ path: { id: 'rock' } });
  });

  it('reports a loading failure', async () => {
    vi.spyOn(sdk, 'adminDisciplinesControllerGetCatalog').mockResolvedValue(
      refused('Service indisponible'),
    );
    renderWithProviders(<DisciplinesPage />);
    expect(await screen.findByText('Service indisponible')).toBeInTheDocument();
  });
});
