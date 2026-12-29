import { screen, waitFor, within } from '@testing-library/react';
import { type UserEvent } from '@testing-library/user-event';
import { Route, Routes } from 'react-router';
import { vi } from 'vitest';
import * as sdk from '../api/generated/sdk.gen';
import { renderWithProviders, setupUser, sleep } from '../test/render';
import { pendingCountQuery } from '../api/queries';
import { useSession } from '../session/sessionStore';
import { router } from '../router';
import { AppLayout, documentTitle, NAV_SECTIONS } from './AppLayout';

const countSpy = (count: number) =>
  vi
    .spyOn(sdk, 'trackCorrectionsControllerPendingCount')
    .mockResolvedValue({ data: { count }, error: undefined } as never);

/** The renewals badge reads the total of a one-row PENDING page. */
const renewalsSpy = (total: number) =>
  vi.spyOn(sdk, 'adminLicenseRenewalsControllerList').mockResolvedValue({
    data: { data: [], meta: { total, skip: 0, take: 1, hasMore: total > 1 } },
    error: undefined,
  } as never);

/** Same reading for the licence proofs badge (#987). */
const claimsSpy = (total: number) =>
  vi.spyOn(sdk, 'adminLicenseClaimsControllerList').mockResolvedValue({
    data: { data: [], meta: { total, skip: 0, take: 1, hasMore: total > 1 } },
    error: undefined,
  } as never);

/** Photos and reports of the partner search (#8), added up. */
const partnersSpy = (photos: number, reports: number) => {
  const page = (total: number) =>
    ({
      data: { data: [], meta: { total, skip: 0, take: 1, hasMore: total > 1 } },
      error: undefined,
    }) as never;
  vi.spyOn(sdk, 'adminPartnerSearchControllerPhotos').mockResolvedValue(page(photos));
  return vi.spyOn(sdk, 'adminPartnerSearchControllerReports').mockResolvedValue(page(reports));
};

/** #801: the optional chairperson page, enabled or not by the API. */
const topTurnierSpy = (enabled: boolean) =>
  vi
    .spyOn(sdk, 'adminTopTurnierControllerStatus')
    .mockResolvedValue({ data: { enabled }, error: undefined } as never);

function renderLayout(path = '/users') {
  return renderWithProviders(
    <Routes>
      <Route element={<AppLayout />}>
        <Route path="/users" element={<p>content</p>} />
        <Route path="/users/:id" element={<p>user page</p>} />
        <Route path="/clubs" element={<p>clubs page</p>} />
        <Route path="*" element={<p>other page</p>} />
      </Route>
      <Route path="/login" element={<p>login page</p>} />
    </Routes>,
    { route: path },
  );
}

let user: UserEvent;

describe('AppLayout', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    user = setupUser();
    renewalsSpy(0);
    claimsSpy(0);
    partnersSpy(0, 0);
    topTurnierSpy(false);
  });

  it('lists eight sections, and the pages of the open one only', () => {
    countSpy(0);
    renderLayout();
    expect(screen.getAllByRole('link').map((link) => link.textContent)).toEqual([
      'À traiter',
      'Personnes',
      'Clubs',
      'Compétitions',
      'Musiques',
      'Annonces',
      'Chiffres',
      'Réglages et journaux',
    ]);
    expect(screen.getByText('content')).toBeInTheDocument();
  });

  it('names the page in the browser tab, never the record shown (#1464)', () => {
    countSpy(0);
    const { unmount } = renderLayout('/audit-log');
    expect(document.title).toBe("Journal d'audit — FFD Connect");
    expect(documentTitle('/')).toBe('À traiter — FFD Connect');
    expect(documentTitle('/users/4f0c')).toBe('Personnes — FFD Connect');
    expect(documentTitle('/stats')).toBe('Statistiques — FFD Connect');
    unmount();
    expect(document.title).toBe('FFD Connect — Administration');
  });

  it('shows the related pages of the open section, on each of its pages', () => {
    countSpy(0);
    renderLayout('/audit-log');
    const pages = screen.getByRole('group', { name: 'Réglages et journaux' });
    expect(within(pages).getByRole('link', { name: 'Disciplines' })).toHaveAttribute(
      'href',
      '/disciplines',
    );
    expect(within(pages).getByRole('link', { name: "Journal d'audit" })).toHaveAttribute(
      'aria-current',
      'page',
    );
    expect(within(pages).getByRole('link', { name: 'Accès données de santé' })).toHaveAttribute(
      'href',
      '/health-data-access-log',
    );
    expect(screen.queryByRole('link', { name: 'Comités' })).toBeNull();
  });

  it('badges « À traiter » with the total of the three queues, refreshed on navigation', async () => {
    const corrections = countSpy(3);
    const claims = claimsSpy(4);
    const renewals = renewalsSpy(2);
    renderLayout();
    const link = screen.getByRole('link', { name: /^À traiter/ });
    expect(await within(link).findByText('9')).toBeInTheDocument();
    expect(renewals).toHaveBeenCalledWith({ query: { status: 'PENDING', take: 1 } });
    await user.click(screen.getByRole('link', { name: 'Clubs' }));
    for (const spy of [corrections, claims, renewals]) {
      await waitFor(() => expect(spy).toHaveBeenCalledTimes(2));
    }
  });

  it('shows no total while one of the queues is unknown', async () => {
    countSpy(3);
    claimsSpy(4);
    const failing = vi
      .spyOn(sdk, 'adminLicenseRenewalsControllerList')
      .mockResolvedValue({ data: undefined, error: { statusCode: 500 } } as never);
    renderLayout();
    await waitFor(() => expect(failing).toHaveBeenCalled());
    await sleep(0);
    expect(screen.getByRole('link', { name: 'À traiter' })).toHaveTextContent(/^À traiter$/);
  });

  it('shows no badge when nothing is pending', async () => {
    const spy = countSpy(0);
    renderLayout();
    await waitFor(() => expect(spy).toHaveBeenCalled());
    expect(screen.getByRole('link', { name: 'À traiter' })).toHaveTextContent(/^À traiter$/);
  });

  it('opens the phone menu with the burger and closes it on navigation', async () => {
    countSpy(0);
    renderLayout();
    const burger = screen.getByRole('button', { name: 'Ouvrir le menu' });
    expect(burger).toHaveAttribute('aria-expanded', 'false');
    expect(burger).toHaveAttribute('aria-controls', 'admin-navbar');
    await user.click(burger);
    expect(screen.getByRole('button', { name: 'Fermer le menu' })).toHaveAttribute(
      'aria-expanded',
      'true',
    );
    await user.click(screen.getByRole('link', { name: 'Clubs' }));
    expect(await screen.findByText('clubs page')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Ouvrir le menu' })).toHaveAttribute(
      'aria-expanded',
      'false',
    );
  });

  it('closes the phone menu when tapping the current section again', async () => {
    countSpy(0);
    renderLayout();
    await user.click(screen.getByRole('button', { name: 'Ouvrir le menu' }));
    await user.click(screen.getByRole('link', { name: 'Personnes' }));
    expect(screen.getByRole('button', { name: 'Ouvrir le menu' })).toHaveAttribute(
      'aria-expanded',
      'false',
    );
  });

  it('hides « Compétitions récentes (chairperson) » while the API disables it (#801)', async () => {
    countSpy(0);
    renderLayout('/competitions');
    await waitFor(() => expect(sdk.adminTopTurnierControllerStatus).toHaveBeenCalled());
    const pages = screen.getByRole('group', { name: 'Compétitions' });
    expect(
      within(pages)
        .getAllByRole('link')
        .map((l) => l.textContent),
    ).toEqual(['Remboursements dus']);
  });

  it('shows « Compétitions récentes (chairperson) » under « Compétitions » when enabled (#801)', async () => {
    countSpy(0);
    topTurnierSpy(true);
    renderLayout('/competitions');
    const link = await screen.findByRole('link', { name: 'Compétitions récentes (chairperson)' });
    expect(link).toHaveAttribute('href', '/chairperson-results');
  });

  it('marks the current section, including its sub-pages', () => {
    countSpy(0);
    renderLayout('/users/42');
    expect(screen.getByRole('link', { name: 'Personnes' })).toHaveAttribute('aria-current', 'page');
    expect(screen.getByRole('link', { name: 'Clubs' })).not.toHaveAttribute('aria-current');
    // The home page is `/`: it must not light up for every page.
    expect(screen.getByRole('link', { name: 'À traiter' })).not.toHaveAttribute('data-active');
  });

  it('marks one current page when a section opens on its first child', () => {
    countSpy(0);
    renderLayout('/stats');
    expect(screen.getByRole('link', { name: 'Chiffres' })).toHaveAttribute('data-active');
    expect(screen.getByRole('link', { name: 'Chiffres' })).not.toHaveAttribute('aria-current');
    expect(screen.getByRole('link', { name: 'Statistiques' })).toHaveAttribute(
      'aria-current',
      'page',
    );
  });

  it('gives access to every list page of the router', () => {
    const inMenu = new Set(
      NAV_SECTIONS.flatMap((s) => [s, ...(s.children ?? [])]).map((p) => p.to),
    );
    const root = router.routes.find((route) => route.path === '/');
    const listPages = (root?.children ?? [])
      .map((route) => `/${route.path ?? ''}`)
      .filter((path) => !/:id|\/new$|\/import$/.test(path));
    expect(listPages.length).toBeGreaterThan(10);
    expect(listPages.filter((path) => !inMenu.has(path))).toEqual([]);
  });

  it('logs out from the menu, revoking the refresh token (#680)', async () => {
    countSpy(0);
    const revoke = vi.spyOn(sdk, 'authControllerLogout').mockResolvedValue({
      data: { success: true, message: 'ok' },
      error: undefined,
    } as never);
    useSession.getState().setSession({
      accessToken: 'a',
      refreshToken: 'r',
      user: { id: 'u1', email: 'a@x.fr', firstName: 'Ada', lastName: 'Admin', role: 'ADMIN' },
    });
    renderLayout();
    await user.click(screen.getByRole('button', { name: 'Déconnexion' }));
    expect(await screen.findByText('login page')).toBeInTheDocument();
    expect(useSession.getState().user).toBeNull();
    expect(revoke).toHaveBeenCalledWith({ body: { refresh_token: 'r' } });
  });

  it('refreshes the count on navigation, never on a timer', async () => {
    const spy = countSpy(3);
    renderLayout();
    await screen.findByText('3');
    expect(spy).toHaveBeenCalledTimes(1);
    await user.click(screen.getByRole('link', { name: 'Clubs' }));
    expect(await screen.findByText('clubs page')).toBeInTheDocument();
    await waitFor(() => expect(spy).toHaveBeenCalledTimes(2));
    expect(pendingCountQuery.refetchInterval).toBeUndefined();
    expect(pendingCountQuery.refetchOnWindowFocus).toBe(false);
    expect(pendingCountQuery.refetchOnReconnect).toBe(false);
    expect(pendingCountQuery.retry).toBe(false);
  });
});
