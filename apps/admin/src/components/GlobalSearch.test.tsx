import { screen, waitFor, within } from '@testing-library/react';
import { type UserEvent } from '@testing-library/user-event';
import { useLocation } from 'react-router';
import { vi } from 'vitest';
import * as sdk from '../api/generated/sdk.gen';
import type { AdminSearchResultDto, AdminSearchUserDto } from '../api/generated/types.gen';
import { fill, renderWithProviders, setupUser, sleep } from '../test/render';
import { GlobalSearch } from './GlobalSearch';

const person = (id: string, over: Partial<AdminSearchUserDto> = {}): AdminSearchUserDto => ({
  id,
  firstName: 'Zoé',
  lastName: 'Martin',
  email: 'zoe@exemple.fr',
  clubName: 'Tempo Club',
  licenseNumber: '0042',
  disabled: false,
  ...over,
});

const NOTHING: AdminSearchResultDto = { users: [], clubs: [], competitions: [] };
const FOUND: AdminSearchResultDto = {
  users: [person('u1'), person('u2', { clubName: null, licenseNumber: null, disabled: true })],
  clubs: [{ id: 'c1', name: 'Zoé Danse', disabled: false }],
  competitions: [
    {
      id: 'p1',
      title: 'Trophée Zoé',
      date: '2027-02-16T08:00:00.000Z',
      endDate: null,
      city: 'Lyon',
    },
  ],
};

const searchSpy = (data: AdminSearchResultDto) =>
  vi
    .spyOn(sdk, 'adminSearchControllerSearch')
    .mockResolvedValue({ data, error: undefined } as never);

function Where() {
  const { pathname, search } = useLocation();
  return <p data-testid="where">{pathname + search}</p>;
}

const where = () => screen.getByTestId('where').textContent;
const field = () => screen.getByRole('combobox', { name: 'Rechercher partout' });
const option = (name: RegExp) => screen.findByRole('option', { name, hidden: true });

let user: UserEvent;

describe('GlobalSearch', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    user = setupUser();
    renderWithProviders(
      <>
        <GlobalSearch />
        <Where />
      </>,
      { route: '/tracks' },
    );
  });

  it('asks nothing below two characters, spaces apart', async () => {
    const spy = searchSpy(FOUND);
    await user.click(field());
    await fill(user, field(), ' z ');
    await sleep(400);
    expect(spy).not.toHaveBeenCalled();
    expect(screen.queryByRole('option', { hidden: true })).not.toBeInTheDocument();
  });

  it('asks once for a text typed letter by letter', async () => {
    const spy = searchSpy(FOUND);
    await user.type(field(), 'martin');
    await option(/Zoé Martin.*0042/);
    expect(spy).toHaveBeenCalledTimes(1);
    expect(spy).toHaveBeenCalledWith({ query: { q: 'martin' } });
  });

  it('shows what tells the records apart, by kind', async () => {
    searchSpy(FOUND);
    await fill(user, field(), 'zoe');
    expect(await option(/Zoé Martin.*0042/)).toHaveTextContent('licence 0042, Tempo Club');
    const other = await option(/zoe@exemple\.fr/);
    expect(within(other).getByText('Désactivé')).toBeInTheDocument();
    expect(await option(/Trophée Zoé/)).toHaveTextContent('16/02/2027, Lyon');
    for (const kind of ['Personnes', 'Clubs', 'Compétitions']) {
      expect(screen.getByText(kind)).toBeInTheDocument();
    }
    expect(screen.getByRole('status')).toHaveTextContent('4 résultats. Entrée ouvre Zoé Martin');
  });

  it('opens the first answer with Enter and empties the field', async () => {
    searchSpy(FOUND);
    await fill(user, field(), 'zoe');
    await option(/Trophée Zoé/);
    await user.keyboard('{Enter}');
    expect(where()).toBe('/users/u1');
    expect(field()).toHaveValue('');
  });

  it('opens another answer with the arrows, or a click', async () => {
    searchSpy(FOUND);
    await fill(user, field(), 'zoe');
    await option(/Zoé Danse/);
    await user.keyboard('{ArrowDown}{ArrowDown}{Enter}');
    expect(where()).toBe('/clubs/c1');

    await user.click(field());
    await fill(user, field(), 'zoe');
    await user.click(await option(/Trophée Zoé/));
    expect(where()).toBe('/competitions/p1');
  });

  it('never opens an answer to the previous text', async () => {
    searchSpy(FOUND);
    await fill(user, field(), 'zoe');
    await option(/Zoé Danse/);
    await user.type(field(), 'x{Enter}');
    expect(where()).toBe('/tracks');
  });

  it('leads to the filtered lists when there may be more', async () => {
    searchSpy({
      ...NOTHING,
      users: ['1', '2', '3', '4', '5'].map((id) => person(id)),
    });
    await fill(user, field(), 'zoé & co');
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('5 résultats'));
    await user.click(await option(/Voir toutes les personnes/));
    expect(where()).toBe(`/users?q=${encodeURIComponent('zoé & co')}`);
  });

  it('says when older competitions are left out', async () => {
    searchSpy({
      ...NOTHING,
      competitions: ['1', '2', '3', '4', '5'].map((id) => ({ ...FOUND.competitions[0], id })),
    });
    await fill(user, field(), 'trophée');
    expect(await screen.findByText(/Les cinq plus récentes/)).toBeInTheDocument();
  });

  it('opens the first answer again once reopened', async () => {
    searchSpy(FOUND);
    await fill(user, field(), 'zoe');
    await option(/Zoé Danse/);
    await user.keyboard('{Escape}');
    expect(field()).toHaveAttribute('aria-expanded', 'false');
    await user.click(field());
    await option(/Zoé Danse/);
    await user.keyboard('{Enter}');
    expect(where()).toBe('/users/u1');
  });

  it('stays closed while nothing is typed', async () => {
    await user.click(field());
    expect(field()).toHaveAttribute('aria-expanded', 'false');
  });

  it('says when nothing matches', async () => {
    searchSpy(NOTHING);
    await fill(user, field(), 'zzz');
    expect(
      await screen.findByText('Aucune personne, aucun club, aucune compétition'),
    ).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent('Aucun résultat');
  });

  it('offers another try after a failure, without retrying by itself', async () => {
    const spy = vi
      .spyOn(sdk, 'adminSearchControllerSearch')
      .mockResolvedValueOnce({ data: undefined, error: { statusCode: 503 } } as never)
      .mockResolvedValue({ data: FOUND, error: undefined } as never);
    await fill(user, field(), 'zoe');
    const retry = await option(/Réessayer/);
    expect(spy).toHaveBeenCalledTimes(1);
    await user.click(retry);
    await option(/Zoé Danse/);
    expect(field()).toHaveValue('zoe');
  });

  it('takes the focus with Ctrl K', async () => {
    await user.keyboard('{Control>}k{/Control}');
    await waitFor(() => expect(field()).toHaveFocus());
  });

  it('leaves Ctrl K alone while a dialog is open', async () => {
    const dialog = document.createElement('div');
    dialog.setAttribute('aria-modal', 'true');
    document.body.append(dialog);
    await user.keyboard('{Control>}k{/Control}');
    expect(field()).not.toHaveFocus();
    dialog.remove();
  });
});
