import { screen, waitFor, within } from '@testing-library/react';
import { type UserEvent } from '@testing-library/user-event';
import { vi } from 'vitest';
import * as sdk from '../api/generated/sdk.gen';
import { renderWithProviders, setupUser } from '../test/render';
import { PartnerSearchPage } from './PartnerSearchPage';

let user: UserEvent;

const page = (rows: object[], total = rows.length) =>
  ({
    data: { data: rows, meta: { total, skip: 0, take: 12, hasMore: false } },
    error: undefined,
  }) as never;
const photo = {
  id: 'p1',
  createdAt: '2026-12-28T09:00:00.000Z',
  user: { id: 'u1', firstName: 'Camille', lastName: 'Exemple' },
};
const report = {
  id: 'r1',
  reason: 'HARASSMENT',
  status: 'OPEN',
  createdAt: '2026-12-28T09:00:00.000Z',
  reviewedAt: null,
  reported: { id: 'u2', firstName: 'Sacha', lastName: 'Exemple' },
  suspended: false,
};

describe('PartnerSearchPage', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    user = setupUser();
  });

  it('accepts a photo, then shows what is left', async () => {
    const list = vi
      .spyOn(sdk, 'adminPartnerSearchControllerPhotos')
      .mockResolvedValueOnce(page([photo]))
      .mockResolvedValue(page([]));
    const approve = vi
      .spyOn(sdk, 'adminPartnerSearchControllerApprovePhoto')
      .mockResolvedValue({ data: {}, error: undefined } as never);
    renderWithProviders(<PartnerSearchPage />, { route: '/partner-search' });

    const card = await screen.findByRole('article', { name: 'Photo de Camille Exemple' });
    await user.click(within(card).getByRole('button', { name: 'Accepter' }));

    expect(await screen.findByText('Aucune photo à vérifier')).toBeInTheDocument();
    expect(approve).toHaveBeenCalledWith({ path: { id: 'p1' } });
    expect(list).toHaveBeenCalledTimes(2);
  });

  it('refuses a photo', async () => {
    vi.spyOn(sdk, 'adminPartnerSearchControllerPhotos').mockResolvedValue(page([photo]));
    const reject = vi
      .spyOn(sdk, 'adminPartnerSearchControllerRejectPhoto')
      .mockResolvedValue({ data: {}, error: undefined } as never);
    renderWithProviders(<PartnerSearchPage />, { route: '/partner-search' });
    await user.click(await screen.findByRole('button', { name: 'Refuser' }));
    await waitFor(() => expect(reject).toHaveBeenCalledWith({ path: { id: 'p1' } }));
  });

  it('opens the photo only when asked', async () => {
    vi.spyOn(sdk, 'adminPartnerSearchControllerPhotos').mockResolvedValue(page([photo]));
    const file = vi.spyOn(sdk, 'adminPartnerSearchControllerPhotoFile').mockResolvedValue({
      data: new Blob(['x'], { type: 'image/jpeg' }),
      error: undefined,
    } as never);
    URL.createObjectURL = vi.fn(() => 'blob:photo');
    URL.revokeObjectURL = vi.fn();
    renderWithProviders(<PartnerSearchPage />, { route: '/partner-search' });
    const open = await screen.findByRole('button', { name: 'Afficher la photo' });
    expect(file).not.toHaveBeenCalled();
    await user.click(open);
    expect(await screen.findByRole('img', { name: 'Photo de Camille Exemple' })).toHaveAttribute(
      'src',
      'blob:photo',
    );
  });

  it('lists the reports of the chosen tab', async () => {
    vi.spyOn(sdk, 'adminPartnerSearchControllerPhotos').mockResolvedValue(page([]));
    const reports = vi
      .spyOn(sdk, 'adminPartnerSearchControllerReports')
      .mockResolvedValue(page([report]));
    renderWithProviders(<PartnerSearchPage />, { route: '/partner-search' });
    await user.click(await screen.findByRole('radio', { name: 'Signalements' }));
    expect(await screen.findByText('Harcèlement')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Traiter' })).toHaveAttribute(
      'href',
      '/partner-search/reports/r1?tab=reports',
    );
    expect(reports).toHaveBeenCalledWith({ query: { status: 'OPEN', skip: 0, take: 50 } });
  });
});
