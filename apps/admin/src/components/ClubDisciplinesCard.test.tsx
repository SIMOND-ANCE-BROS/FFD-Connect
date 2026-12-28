import { Notifications } from '@mantine/notifications';
import { screen } from '@testing-library/react';
import { vi } from 'vitest';
import * as sdk from '../api/generated/sdk.gen';
import { renderWithProviders, setupUser } from '../test/render';
import { ClubDisciplinesCard } from './ClubDisciplinesCard';

const LATIN = { code: 'LATIN', label: 'Danses latines', domainCode: 'LATINES_STANDARDS' };
const STANDARD = { code: 'STANDARD', label: 'Danses standards', domainCode: 'LATINES_STANDARDS' };

const ok = (data: unknown) => ({ data, error: undefined }) as never;

function setup(declared: boolean, disciplines = [LATIN]) {
  vi.spyOn(sdk, 'adminClubDisciplinesControllerGetClubDisciplines').mockResolvedValue(
    ok({ disciplines, capabilities: ['COUPLE'], declared }),
  );
  renderWithProviders(
    <>
      <Notifications />
      <ClubDisciplinesCard clubId="c1" />
    </>,
  );
}

describe('ClubDisciplinesCard (#1025)', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    vi.spyOn(sdk, 'adminDisciplinesControllerGetCatalog').mockResolvedValue(
      ok({
        domains: [
          {
            code: 'LATINES_STANDARDS',
            label: 'Latines & standards',
            capabilities: [],
            disciplines: [
              { ...LATIN, active: true, aliases: [] },
              { ...STANDARD, active: true, aliases: [] },
              { code: 'OLD', label: 'Retirée', active: false, aliases: [] },
            ],
          },
        ],
      }),
    );
  });

  it('adds a discipline and sends the whole list', async () => {
    const user = setupUser();
    const put = vi
      .spyOn(sdk, 'adminClubDisciplinesControllerSetClubDisciplines')
      .mockResolvedValue(
        ok({ disciplines: [LATIN, STANDARD], capabilities: ['COUPLE'], declared: true }),
      );
    setup(true);
    expect(await screen.findByText('Danses latines')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Modifier : Disciplines' }));
    const button = screen.getByRole('button', { name: 'Enregistrer' });
    expect(button).toBeDisabled();
    await user.click(screen.getByRole('textbox', { name: /Disciplines proposées/ }));
    expect(screen.queryByRole('option', { name: 'Retirée' })).not.toBeInTheDocument();
    await user.click(await screen.findByRole('option', { name: 'Danses standards' }));
    await user.click(button);
    expect(put).toHaveBeenCalledWith({
      path: { id: 'c1' },
      body: { disciplineCodes: ['LATIN', 'STANDARD'] },
    });
    expect(await screen.findByText('Disciplines mises à jour')).toBeInTheDocument();
  });

  it('says when the default applies, and lets the admin confirm it', async () => {
    const user = setupUser();
    setup(false);
    expect(await screen.findByText(/danse sportive est appliquée par défaut/)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Modifier : Disciplines' }));
    expect(screen.getByRole('button', { name: 'Enregistrer' })).toBeEnabled();
  });

  it('shows the server refusal', async () => {
    const user = setupUser();
    vi.spyOn(sdk, 'adminClubDisciplinesControllerSetClubDisciplines').mockResolvedValue({
      data: undefined,
      error: { message: 'Discipline inconnue ou inactive : LATIN' },
      response: new Response(null, { status: 400 }),
    } as never);
    setup(false);
    await user.click(await screen.findByRole('button', { name: 'Modifier : Disciplines' }));
    await user.click(screen.getByRole('button', { name: 'Enregistrer' }));
    expect(await screen.findByText(/Discipline inconnue ou inactive/)).toBeInTheDocument();
  });

  it('reports a loading failure', async () => {
    vi.spyOn(sdk, 'adminClubDisciplinesControllerGetClubDisciplines').mockResolvedValue({
      data: undefined,
      error: { message: 'x' },
    } as never);
    renderWithProviders(<ClubDisciplinesCard clubId="c1" />);
    expect(await screen.findByText(/Impossible de charger les disciplines/)).toBeInTheDocument();
  });
});
