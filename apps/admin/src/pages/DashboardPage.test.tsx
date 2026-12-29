import { screen, within } from '@testing-library/react';
import { vi } from 'vitest';
import * as sdk from '../api/generated/sdk.gen';
import type { AuditLogEntryDto } from '../api/generated/types.gen';
import { renderWithProviders, setupUser } from '../test/render';
import { DashboardPage } from './DashboardPage';

const ok = (data: unknown) => ({ data, error: undefined }) as never;
const failure = { data: undefined, error: { statusCode: 500 } } as never;
const page = (data: unknown[], total = data.length) =>
  ok({ data, meta: { total, skip: 0, take: 20, hasMore: total > data.length } });

const renewal = {
  id: 'r1',
  status: 'PENDING',
  createdAt: '2026-12-02T10:00:00.000Z',
  submittedAt: '2026-12-02T10:00:00.000Z',
  user: { id: 'u1', firstName: 'Ana', lastName: 'Rey', license: null },
  documents: [{ id: 'd1', type: 'MEDICAL_CERTIFICATE', createdAt: '2026-12-02T10:00:00.000Z' }],
};
const claim = {
  id: 'k1',
  status: 'PENDING',
  licenseNumber: '00481200',
  numberMatches: true,
  nameMatches: true,
  submittedAt: '2026-12-01T10:00:00.000Z',
  user: { id: 'u2', firstName: 'Luc', lastName: 'Bel' },
};
const correction = {
  id: 'm1',
  reason: 'DANCE',
  createdAt: '2026-12-03T10:00:00.000Z',
  proposed: { title: null, artist: null, style: 'RUMBA', bpm: null, clashTimecodes: null },
  track: { title: 'Vent du sud', artist: 'Orchestre Belleville' },
};
const competition = (id: string, title: string) => ({
  id,
  title,
  date: '2026-12-20T00:00:00.000Z',
  endDate: null,
  location: null,
  city: 'Lyon',
  status: 'PAST',
});
const entry = (over: Partial<AuditLogEntryDto>): AuditLogEntryDto => ({
  id: 'a1',
  action: 'CLUB_CREATE',
  targetType: 'CLUB',
  targetId: 'c1',
  actorId: 'u1',
  actorName: 'Ada Admin',
  createdAt: '2026-10-11T08:30:00.000Z',
  ...over,
});

/** Everything answers, empty: each test overrides what it is about. */
function mockApi() {
  return {
    renewals: vi.spyOn(sdk, 'adminLicenseRenewalsControllerList').mockResolvedValue(page([])),
    claims: vi.spyOn(sdk, 'adminLicenseClaimsControllerList').mockResolvedValue(page([])),
    corrections: vi.spyOn(sdk, 'trackCorrectionsControllerList').mockResolvedValue(page([])),
    photos: vi.spyOn(sdk, 'adminPartnerSearchControllerPhotos').mockResolvedValue(page([])),
    reports: vi.spyOn(sdk, 'adminPartnerSearchControllerReports').mockResolvedValue(page([])),
    competitions: vi.spyOn(sdk, 'competitionsControllerFindAll').mockResolvedValue(page([])),
    results: vi
      .spyOn(sdk, 'adminCompetitionsControllerResultsStatusList')
      .mockResolvedValue(ok([])),
    refunds: vi.spyOn(sdk, 'adminRefundsDueControllerList').mockResolvedValue(page([])),
    stats: vi
      .spyOn(sdk, 'adminStatsControllerGet')
      .mockResolvedValue(ok({ licences: { expiring30d: 0 } })),
    audit: vi.spyOn(sdk, 'adminControllerAuditLog').mockResolvedValue(page([])),
  };
}

const requests = () => screen.getByRole('region', { name: 'Demandes' });
const requestLinks = () =>
  within(within(requests()).getByRole('list'))
    .getAllByRole('link')
    .map((link) => link.getAttribute('href'));

describe('DashboardPage', () => {
  let api: ReturnType<typeof mockApi>;
  beforeEach(() => {
    vi.restoreAllMocks();
    api = mockApi();
  });

  function withRequests() {
    api.renewals.mockResolvedValue(page([renewal]));
    api.claims.mockResolvedValue(page([claim]));
    api.corrections.mockResolvedValue(page([correction]));
  }

  it('lists the requests of the three queues together, the oldest first', async () => {
    withRequests();
    renderWithProviders(<DashboardPage />);
    expect(
      await screen.findByRole('heading', { level: 1, name: '3 demandes attendent votre décision' }),
    ).toBeInTheDocument();
    expect(requestLinks()).toEqual([
      '/license-claims/k1',
      '/license-renewals/r1',
      '/moderation/m1',
    ]);
    expect(within(requests()).getByText('Licence 00481200 ; numéro retrouvé, nom retrouvé'));
    expect(api.renewals).toHaveBeenCalledWith({ query: { status: 'PENDING', skip: 0, take: 20 } });
  });

  it('filters by type, and keeps the filter in the URL', async () => {
    withRequests();
    const user = setupUser();
    renderWithProviders(<DashboardPage />);
    await user.click(await screen.findByRole('button', { name: 'Musiques (1)' }));
    expect(requestLinks()).toEqual(['/moderation/m1']);
    expect(screen.getByRole('button', { name: 'Musiques (1)' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await user.click(screen.getByRole('button', { name: 'Tout (3)' }));
    expect(requestLinks()).toHaveLength(3);
  });

  it('opens on the type named in the URL', async () => {
    withRequests();
    renderWithProviders(<DashboardPage />, { route: '/?type=renewals' });
    await screen.findByRole('button', { name: 'Renouvellements (1)' });
    expect(requestLinks()).toEqual(['/license-renewals/r1']);
  });

  it('shows the queues that answered while another is still loading', async () => {
    withRequests();
    api.claims.mockReturnValue(new Promise<never>(() => undefined) as never);
    renderWithProviders(<DashboardPage />);
    expect(
      await screen.findByText('Chargement en cours : preuves de licence…'),
    ).toBeInTheDocument();
    expect(requestLinks()).toEqual(['/license-renewals/r1', '/moderation/m1']);
    expect(screen.getByRole('button', { name: 'Tout' })).toBeInTheDocument();
  });

  it('does not say everything is handled when only the chosen type is empty', async () => {
    api.renewals.mockResolvedValue(page([renewal]));
    renderWithProviders(<DashboardPage />, { route: '/?type=claims' });
    expect(await screen.findByText('Aucune demande de ce type')).toBeInTheDocument();
    expect(screen.queryByText('Tout est traité')).toBeNull();
  });

  it('says when everything is handled', async () => {
    renderWithProviders(<DashboardPage />);
    expect(await screen.findByText('Tout est traité')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Aucune demande à traiter' })).toBeInTheDocument();
  });

  it('keeps the other queues when one fails, without a misleading total', async () => {
    withRequests();
    api.claims.mockResolvedValue(failure);
    const user = setupUser();
    renderWithProviders(<DashboardPage />);
    expect(await screen.findByText('Il manque : preuves de licence.')).toBeInTheDocument();
    expect(requestLinks()).toEqual(['/license-renewals/r1', '/moderation/m1']);
    expect(screen.getByRole('heading', { level: 1, name: 'À traiter' })).toBeInTheDocument();
    expect(screen.queryByText('Tout est traité')).toBeNull();

    expect(screen.getByRole('button', { name: 'Tout' })).toBeInTheDocument();

    let answer: (value: never) => void = () => undefined;
    api.claims.mockReturnValue(new Promise<never>((resolve) => (answer = resolve)) as never);
    await user.click(screen.getByRole('button', { name: 'Réessayer' }));
    // While it is tried again, the other queues and the alert stay in place.
    expect(requestLinks()).toEqual(['/license-renewals/r1', '/moderation/m1']);
    expect(screen.getByText('Il manque : preuves de licence.')).toBeInTheDocument();
    answer(page([claim]));
    expect(
      await screen.findByRole('heading', { name: '3 demandes attendent votre décision' }),
    ).toBeInTheDocument();
  });

  it('links to the whole queue when it holds more than the page shows', async () => {
    api.renewals.mockResolvedValue(page([renewal], 45));
    renderWithProviders(<DashboardPage />);
    expect(await screen.findByRole('link', { name: 'Voir les 45' })).toHaveAttribute(
      'href',
      '/license-renewals',
    );
    expect(
      screen.getByRole('heading', { name: '45 demandes attendent votre décision' }),
    ).toBeInTheDocument();
  });

  it('watches finished competitions without all their results, refunds and expiring licences', async () => {
    api.competitions.mockResolvedValue(
      page([competition('p1', 'Coupe du Rhône'), competition('p2', 'Open de Nantes')]),
    );
    api.results.mockResolvedValue(
      ok([
        { competitionId: 'p1', eventCount: 4, eventsWithResults: 1, resultsStatus: 'PARTIAL' },
        { competitionId: 'p2', eventCount: 2, eventsWithResults: 2, resultsStatus: 'COMPLETE' },
      ]),
    );
    api.refunds.mockResolvedValue(page([{}], 2));
    api.stats.mockResolvedValue(ok({ licences: { expiring30d: 1 } }));
    renderWithProviders(<DashboardPage />);
    const watch = screen.getByRole('region', { name: 'À surveiller' });
    expect(
      await within(watch).findByRole('link', { name: 'Résultats à compléter : Coupe du Rhône' }),
    ).toHaveAttribute('href', '/competitions/p1');
    expect(within(watch).queryByText(/Open de Nantes/)).toBeNull();
    expect(within(watch).getByRole('link', { name: '2 remboursements dus' })).toHaveAttribute(
      'href',
      '/refunds-due',
    );
    expect(
      within(watch).getByRole('link', { name: '1 licence expire sous 30 jours' }),
    ).toBeInTheDocument();
    expect(api.competitions).toHaveBeenCalledWith({
      query: { skip: 0, take: 10, period: 'PAST' },
    });
  });

  it('names three competitions at most, and counts the others', async () => {
    const ids = ['p1', 'p2', 'p3', 'p4', 'p5'];
    api.competitions.mockResolvedValue(page(ids.map((id) => competition(id, `Coupe ${id}`))));
    api.results.mockResolvedValue(
      ok(
        ids.map((competitionId) => ({
          competitionId,
          eventCount: 2,
          eventsWithResults: 0,
          resultsStatus: 'NONE',
        })),
      ),
    );
    renderWithProviders(<DashboardPage />);
    expect(
      await screen.findByText('Résultats à compléter aussi pour 2 autres'),
    ).toBeInTheDocument();
    expect(screen.getAllByRole('link', { name: /^Résultats à compléter/ })).toHaveLength(3);
  });

  it('does not claim there is nothing to watch when a source fails', async () => {
    api.stats.mockResolvedValue(failure);
    renderWithProviders(<DashboardPage />);
    const watch = screen.getByRole('region', { name: 'À surveiller' });
    expect(await within(watch).findByRole('alert')).toBeInTheDocument();
    expect(within(watch).queryByText('Rien à signaler.')).toBeNull();
  });

  it('lists the latest changes with their author', async () => {
    api.audit.mockResolvedValue(
      page([entry({}), entry({ id: 'a2', action: 'USER_DELETE', actorName: null })]),
    );
    renderWithProviders(<DashboardPage />);
    const section = screen.getByRole('region', { name: 'Derniers changements' });
    expect(await within(section).findByText('Création de club')).toBeInTheDocument();
    expect(within(section).getByText(/^Ada Admin, 11\/10\/2026/)).toBeInTheDocument();
    expect(within(section).getByText(/^Système, /)).toBeInTheDocument();
    expect(within(section).getByRole('link', { name: 'Voir le journal' })).toHaveAttribute(
      'href',
      '/audit-log',
    );
  });

  it('asks for real changes only, not for the consultations (#1464)', () => {
    renderWithProviders(<DashboardPage />);
    const query = api.audit.mock.calls[0]?.[0]?.query as { filters?: string };
    expect(JSON.parse(query.filters ?? '[]')).toEqual([
      {
        field: 'action',
        op: 'notIn',
        value: [
          'LICENSE_RENEWAL_VIEW',
          'LICENSE_RENEWAL_DOCUMENT_VIEW',
          'LICENSE_CLAIM_VIEW',
          'LICENSE_CLAIM_DOCUMENT_VIEW',
        ],
      },
    ]);
  });
});
