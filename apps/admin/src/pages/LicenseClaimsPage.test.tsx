import { screen } from '@testing-library/react';
import { type UserEvent } from '@testing-library/user-event';
import { vi } from 'vitest';
import * as sdk from '../api/generated/sdk.gen';
import { UNAVAILABLE_MESSAGE } from '../lib/apiError';
import { renderWithProviders, setupUser } from '../test/render';
import { mockPhoneViewport } from '../test/viewport';
import { LicenseClaimsPage } from './LicenseClaimsPage';

let user: UserEvent;

const row = (overrides: Record<string, unknown> = {}) => ({
  id: 'c1',
  status: 'PENDING',
  licenseNumber: '20060102-123-0101',
  submittedAt: '2026-12-23T09:00:00.000Z',
  reviewedAt: null,
  numberMatches: true,
  nameMatches: false,
  user: { id: 'u1', firstName: 'Eva', lastName: 'Martin' },
  reviewedBy: null,
  decidedAutomatically: false,
  ...overrides,
});

const mockList = (rows: object[], total = rows.length) =>
  vi.spyOn(sdk, 'adminLicenseClaimsControllerList').mockResolvedValue({
    data: { data: rows, meta: { total, skip: 0, take: 50, hasMore: false } },
    error: undefined,
  } as never);

const renderPage = (route = '/license-claims') =>
  renderWithProviders(<LicenseClaimsPage />, { route });

describe('LicenseClaimsPage', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    user = setupUser();
  });

  it('lists the pending proofs with what the automatic reading found', async () => {
    const spy = mockList([row()]);
    renderPage();
    expect(await screen.findByRole('link', { name: 'Eva Martin' })).toHaveAttribute(
      'href',
      '/users/u1',
    );
    expect(screen.getByText('20060102-123-0101')).toBeInTheDocument();
    expect(screen.getByText('Numéro retrouvé, nom non retrouvé')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Traiter' })).toHaveAttribute(
      'href',
      '/license-claims/c1',
    );
    expect(spy).toHaveBeenCalledWith({ query: { status: 'PENDING', skip: 0, take: 50 } });
  });

  it('switches to the decided ones and says who decided', async () => {
    const spy = mockList([row({ status: 'APPROVED', decidedAutomatically: true })]);
    renderPage();
    await screen.findByRole('link', { name: 'Eva Martin' });
    await user.click(screen.getByRole('radio', { name: 'Acceptées' }));
    // Column header and value.
    expect(await screen.findByRole('link', { name: 'Voir' })).toHaveAttribute(
      'href',
      '/license-claims/c1?status=APPROVED',
    );
    expect(screen.getAllByText('Lecture automatique')).toHaveLength(2);
    expect(spy).toHaveBeenLastCalledWith({ query: { status: 'APPROVED', skip: 0, take: 50 } });
  });

  it('pages through a long queue', async () => {
    const spy = mockList([row()], 120);
    renderPage();
    await user.click(await screen.findByRole('button', { name: '2' }));
    expect(spy).toHaveBeenLastCalledWith({ query: { status: 'PENDING', skip: 50, take: 50 } });
  });

  it('shows cards on a phone', async () => {
    mockPhoneViewport();
    mockList([row()]);
    renderPage();
    expect(await screen.findByText('Eva Martin')).toBeInTheDocument();
    expect(screen.queryByRole('columnheader')).toBeNull();
  });

  it('says the queue is empty', async () => {
    mockList([]);
    renderPage();
    expect(await screen.findByText('Aucune demande')).toBeInTheDocument();
  });

  it('says it when the API is unreachable', async () => {
    vi.spyOn(sdk, 'adminLicenseClaimsControllerList').mockRejectedValue(new TypeError('network'));
    renderPage();
    expect(await screen.findByText(UNAVAILABLE_MESSAGE)).toBeInTheDocument();
  });
});
