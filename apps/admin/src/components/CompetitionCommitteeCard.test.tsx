import { Notifications } from '@mantine/notifications';
import { screen } from '@testing-library/react';
import { vi } from 'vitest';
import * as sdk from '../api/generated/sdk.gen';
import { renderWithProviders, setupUser } from '../test/render';
import { CompetitionCommitteeCard } from './CompetitionCommitteeCard';

const ok = (data: unknown) => ({ data, error: undefined }) as never;
const LIST = {
  committees: [
    { id: 'bzh', name: 'Bretagne', parentId: null, clubCount: 0, competitionCount: 0 },
    { id: 'corse', name: 'Corse', parentId: null, clubCount: 0, competitionCount: 0 },
  ],
  unattachedClubCount: 0,
};

function setup() {
  const user = setupUser();
  renderWithProviders(
    <>
      <Notifications />
      <CompetitionCommitteeCard competitionId="comp-1" />
    </>,
  );
  return user;
}

const field = () => screen.findByRole('textbox', { name: 'Comité' });

describe('CompetitionCommitteeCard (#649)', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    vi.spyOn(sdk, 'adminCommitteesControllerList').mockResolvedValue(ok(LIST));
    vi.spyOn(sdk, 'adminCommitteesControllerCompetitionCommittee').mockResolvedValue(
      ok({ committeeId: 'bzh' }),
    );
  });

  it('shows the current committee and saves the one picked', async () => {
    const put = vi
      .spyOn(sdk, 'adminCommitteesControllerSetCompetitionCommittee')
      .mockResolvedValue(ok({ committeeId: 'corse' }));
    const user = setup();
    expect(await field()).toHaveValue('Bretagne');
    await user.click(await field());
    await user.click(await screen.findByRole('option', { name: 'Corse' }));
    expect(await screen.findByText('Comité organisateur mis à jour')).toBeInTheDocument();
    expect(await field()).toHaveValue('Corse');
    expect(put).toHaveBeenCalledWith({
      path: { competitionId: 'comp-1' },
      body: { committeeId: 'corse' },
    });
  });

  it('keeps the saved committee when the save fails', async () => {
    vi.spyOn(sdk, 'adminCommitteesControllerSetCompetitionCommittee').mockResolvedValue({
      data: undefined,
      error: { message: 'Comité introuvable' },
      response: new Response(null, { status: 404 }),
    } as never);
    const user = setup();
    await user.click(await field());
    await user.click(await screen.findByRole('option', { name: 'Corse' }));
    expect(await screen.findByText('Comité introuvable')).toBeInTheDocument();
    expect(await field()).toHaveValue('Bretagne');
  });

  it('says so when the committee cannot be loaded', async () => {
    vi.spyOn(sdk, 'adminCommitteesControllerList').mockResolvedValue({
      data: undefined,
      error: {},
      response: new Response(null, { status: 500 }),
    } as never);
    setup();
    expect(
      await screen.findByText('Impossible de charger le comité organisateur.', undefined, {
        timeout: 5000,
      }),
    ).toBeInTheDocument();
  });
});
