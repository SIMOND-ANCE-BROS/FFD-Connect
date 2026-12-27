import { MantineProvider } from '@mantine/core';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router';
import { vi } from 'vitest';
import * as sdk from '../api/generated/sdk.gen';
import { testTheme } from '../test/render';
import { API_ORIGIN } from '../config';
import { useSession } from '../session/sessionStore';
import { LoginPage } from './LoginPage';

function renderLogin() {
  return render(
    <MantineProvider theme={testTheme}>
      <MemoryRouter initialEntries={['/login']}>
        <Routes>
          <Route path="/login" element={<LoginPage />} />
          <Route path="/" element={<p>home page</p>} />
        </Routes>
      </MemoryRouter>
    </MantineProvider>,
  );
}

async function submit() {
  await userEvent.type(await screen.findByLabelText(/email/i), 'a@x.fr');
  await userEvent.type(screen.getByLabelText(/mot de passe/i, { selector: 'input' }), 'secret');
  await userEvent.click(screen.getByRole('button', { name: /se connecter/i }));
}

const loginOk = (role: string, roles?: string[]) => ({
  data: {
    access_token: 'at',
    refresh_token: 'rt',
    user: { id: 'a1', email: 'a@x.fr', firstName: 'G', lastName: 'S', role, roles },
  },
  error: undefined,
  response: new Response(null, { status: 200 }),
});

describe('LoginPage', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    useSession.getState().clear();
    vi.spyOn(sdk, 'healthControllerCheck').mockResolvedValue({
      data: {},
      error: undefined,
    } as never);
  });

  it('logs an ADMIN in and goes to the dashboard', async () => {
    const login = vi.spyOn(sdk, 'authControllerLogin').mockResolvedValue(loginOk('ADMIN') as never);
    renderLogin();
    await submit();
    expect(await screen.findByText('home page')).toBeInTheDocument();
    expect(login).toHaveBeenCalledWith({ body: { username: 'a@x.fr', password: 'secret' } });
    expect(useSession.getState().user?.role).toBe('ADMIN');
  });

  it('refuses a non-admin and keeps no session', async () => {
    vi.spyOn(sdk, 'authControllerLogin').mockResolvedValue(loginOk('CLUB') as never);
    renderLogin();
    await submit();
    expect(await screen.findByText(/réservé aux administrateurs/i)).toBeInTheDocument();
    expect(useSession.getState().accessToken).toBeNull();
  });

  it('lets a LICENSEE with an extra ADMIN role in, and keeps its roles', async () => {
    vi.spyOn(sdk, 'authControllerLogin').mockResolvedValue(
      loginOk('LICENSEE', ['LICENSEE', 'ADMIN']) as never,
    );
    renderLogin();
    await submit();
    expect(await screen.findByText('home page')).toBeInTheDocument();
    expect(useSession.getState().user?.roles).toEqual(['LICENSEE', 'ADMIN']);
  });

  it('refuses a plain LICENSEE whose roles do not include ADMIN', async () => {
    vi.spyOn(sdk, 'authControllerLogin').mockResolvedValue(
      loginOk('LICENSEE', ['LICENSEE', 'STAFF']) as never,
    );
    renderLogin();
    await submit();
    expect(await screen.findByText(/réservé aux administrateurs/i)).toBeInTheDocument();
    expect(useSession.getState().accessToken).toBeNull();
  });

  it('shows invalid credentials on 401', async () => {
    vi.spyOn(sdk, 'authControllerLogin').mockResolvedValue({
      data: undefined,
      error: { message: 'Invalid credentials' },
      response: new Response(null, { status: 401 }),
    } as never);
    renderLogin();
    await submit();
    expect(await screen.findByText(/identifiants incorrects/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/mot de passe/i, { selector: 'input' })).toHaveFocus();
  });

  it('reports an unavailable server (not a password error) on network failure', async () => {
    // Real shape: the generated client catches fetch's TypeError (no response).
    vi.spyOn(sdk, 'authControllerLogin').mockResolvedValue({
      data: undefined,
      error: new TypeError('Failed to fetch'),
      response: undefined,
    } as never);
    renderLogin();
    await submit();
    expect(
      await screen.findByText('Serveur injoignable, réessayez dans un instant.'),
    ).toBeInTheDocument();
    expect(screen.queryByText(/identifiants incorrects/i)).toBeNull();
  });

  it('reports an unavailable server if the login call rejects', async () => {
    vi.spyOn(sdk, 'authControllerLogin').mockRejectedValue(new TypeError('Failed to fetch'));
    renderLogin();
    await submit();
    expect(
      await screen.findByText('Serveur injoignable, réessayez dans un instant.'),
    ).toBeInTheDocument();
    expect(screen.queryByText(/identifiants incorrects/i)).toBeNull();
  });

  it('names the password visibility toggle for assistive tech', async () => {
    renderLogin();
    expect(
      await screen.findByRole('button', { name: 'Afficher ou masquer le mot de passe' }),
    ).toBeInTheDocument();
  });

  it('wakes the backend on the origin /health, outside the /api/v1 prefix', async () => {
    renderLogin();
    await screen.findByRole('button', { name: /se connecter/i });
    expect(sdk.healthControllerCheck).toHaveBeenCalledWith({ baseUrl: API_ORIGIN });
    expect(API_ORIGIN).not.toMatch(/\/api\/v1\/?$/);
  });

  it('signs in as soon as a cold server answers', async () => {
    let wake: () => void = () => {};
    vi.spyOn(sdk, 'healthControllerCheck').mockReturnValue(
      new Promise((resolve) => {
        wake = () => resolve({ data: {}, error: undefined } as never);
      }) as never,
    );
    renderLogin();
    const login = vi.spyOn(sdk, 'authControllerLogin').mockResolvedValue(loginOk('ADMIN') as never);
    expect(screen.getByRole('status')).toHaveTextContent('Le serveur se réveille.');
    await submit();
    expect(screen.getByRole('status')).toHaveTextContent('La connexion se fera dès qu’il répond.');
    expect(login).not.toHaveBeenCalled();
    expect(screen.getByLabelText(/email/i)).toHaveAttribute('readonly');
    wake();
    expect(await screen.findByText('home page')).toBeInTheDocument();
    expect(login).toHaveBeenCalledTimes(1);
  });
});
