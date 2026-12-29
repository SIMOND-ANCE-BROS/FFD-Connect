import { screen, waitFor } from '@testing-library/react';
import { type UserEvent } from '@testing-library/user-event';
import { Route, Routes } from 'react-router';
import { vi } from 'vitest';
import * as sdk from '../api/generated/sdk.gen';
import { renderWithProviders, setupUser } from '../test/render';
import { PartnerReportPage } from './PartnerReportPage';

let user: UserEvent;

const report = {
  id: 'r1',
  reason: 'HARASSMENT',
  status: 'OPEN',
  createdAt: '2026-12-28T09:00:00.000Z',
  reviewedAt: null,
  reported: { id: 'u2', firstName: 'Sacha', lastName: 'Exemple' },
  suspended: false,
  comment: 'Insiste malgré un refus',
  reporter: { id: 'u1', firstName: 'Camille', lastName: 'Exemple' },
  messages: [
    { fromReporter: true, body: 'Non merci', createdAt: '2026-12-28T08:00:00.000Z' },
    { fromReporter: false, body: 'Réponds-moi', createdAt: '2026-12-28T08:05:00.000Z' },
  ],
  photoIds: ['p1'],
  about: null,
};
const done = { data: {}, error: undefined } as never;
const mockReport = (over: object = {}) =>
  vi
    .spyOn(sdk, 'adminPartnerSearchControllerReport')
    .mockResolvedValue({ data: { ...report, ...over }, error: undefined } as never);

const renderPage = () =>
  renderWithProviders(
    <Routes>
      <Route path="/partner-search/reports/:id" element={<PartnerReportPage />} />
    </Routes>,
    { route: '/partner-search/reports/r1' },
  );

describe('PartnerReportPage', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    user = setupUser();
  });

  it('shows who said what, and suspends the access', async () => {
    mockReport();
    const suspend = vi.spyOn(sdk, 'adminPartnerSearchControllerSuspend').mockResolvedValue(done);
    renderPage();
    expect(await screen.findByText('Insiste malgré un refus')).toBeInTheDocument();
    expect(screen.getByText(/^La personne qui signale,/)).toBeInTheDocument();
    expect(screen.getByText(/^Sacha Exemple,/)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Suspendre l’accès' }));
    await waitFor(() => expect(suspend).toHaveBeenCalledWith({ path: { id: 'r1' } }));
  });

  it('withdraws a photo of the profile', async () => {
    mockReport();
    const reject = vi.spyOn(sdk, 'adminPartnerSearchControllerRejectPhoto').mockResolvedValue(done);
    renderPage();
    await user.click(await screen.findByRole('button', { name: 'Retirer la photo 1' }));
    await waitFor(() => expect(reject).toHaveBeenCalledWith({ path: { id: 'p1' } }));
  });

  it('gives the access back once suspended', async () => {
    mockReport({ status: 'SUSPENDED', suspended: true, reviewedAt: '2026-12-28T10:00:00.000Z' });
    const lift = vi
      .spyOn(sdk, 'adminPartnerSearchControllerLiftSuspension')
      .mockResolvedValue(done);
    renderPage();
    await user.click(await screen.findByRole('button', { name: 'Rendre l’accès' }));
    await waitFor(() => expect(lift).toHaveBeenCalledWith({ path: { id: 'r1' } }));
    expect(screen.queryByRole('button', { name: 'Classer sans suite' })).toBeNull();
  });

  it('says why a decision failed', async () => {
    mockReport({ reporter: null });
    vi.spyOn(sdk, 'adminPartnerSearchControllerDismiss').mockResolvedValue({
      data: undefined,
      error: { statusCode: 409, message: 'Ce signalement a déjà été traité.' },
    } as never);
    renderPage();
    expect(await screen.findByText(/un compte supprimé/)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Classer sans suite' }));
    expect(await screen.findByText('Ce signalement a déjà été traité.')).toBeInTheDocument();
  });
});
