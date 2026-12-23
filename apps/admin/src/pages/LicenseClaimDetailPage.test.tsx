import { Notifications } from '@mantine/notifications';
import { screen } from '@testing-library/react';
import { type UserEvent } from '@testing-library/user-event';
import { Route, Routes } from 'react-router';
import { vi } from 'vitest';
import * as sdk from '../api/generated/sdk.gen';
import { renderWithProviders, setupUser } from '../test/render';
import { LicenseClaimDetailPage } from './LicenseClaimDetailPage';

let user: UserEvent;

const free = {
  number: '20060102-123-0101',
  state: 'FREE',
  validUntil: '2027-08-31T21:59:59.999Z',
  clubName: 'Danse Lyon',
  holder: null,
};

const pending = {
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
  hasDocument: true,
  rejectionReason: null,
  licence: free,
};

const held = {
  ...pending,
  licence: {
    ...free,
    state: 'HELD',
    holder: { id: 'u2', firstName: 'Paul', lastName: 'Durand' },
  },
};

const ok = (data: unknown) => ({ data, error: undefined }) as never;

function renderPage(item: object) {
  const detail = vi.spyOn(sdk, 'adminLicenseClaimsControllerDetail').mockResolvedValue(ok(item));
  renderWithProviders(
    <>
      <Notifications />
      <Routes>
        <Route path="/license-claims/:id" element={<LicenseClaimDetailPage />} />
      </Routes>
    </>,
    { route: '/license-claims/c1' },
  );
  return detail;
}

describe('LicenseClaimDetailPage', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    user = setupUser();
  });

  it('shows the request without opening the attestation', async () => {
    const file = vi.spyOn(sdk, 'adminLicenseClaimsControllerFile');
    const detail = renderPage(pending);
    expect(await screen.findByRole('heading', { name: 'Eva Martin' })).toBeInTheDocument();
    expect(screen.getByText('Club : Danse Lyon')).toBeInTheDocument();
    expect(screen.getByText('Aucun compte n’a jamais eu cette licence.')).toBeInTheDocument();
    expect(detail).toHaveBeenCalledWith({ path: { id: 'c1' } });
    expect(file).not.toHaveBeenCalled();
  });

  it('opens the attestation on click, uncached', async () => {
    Object.assign(URL, { createObjectURL: () => 'blob:a', revokeObjectURL: vi.fn() });
    const file = vi
      .spyOn(sdk, 'adminLicenseClaimsControllerFile')
      .mockResolvedValue(ok(new Blob(['x'], { type: 'image/jpeg' })));
    renderPage(pending);
    await user.click(await screen.findByRole('button', { name: 'Afficher le document' }));
    expect(await screen.findByRole('img', { name: 'Attestation de licence' })).toBeInTheDocument();
    expect(file).toHaveBeenCalledWith(
      expect.objectContaining({ path: { id: 'c1' }, parseAs: 'blob', cache: 'no-store' }),
    );
  });

  it('approves a free licence', async () => {
    const approve = vi
      .spyOn(sdk, 'adminLicenseClaimsControllerApprove')
      .mockResolvedValue(
        ok({ ...pending, status: 'APPROVED', reviewedAt: '2026-12-23T10:00:00.000Z' }),
      );
    renderPage(pending);
    await user.click(await screen.findByRole('button', { name: 'Accepter' }));
    expect(await screen.findByText('Licence rattachée')).toBeInTheDocument();
    expect(approve).toHaveBeenCalledWith({ path: { id: 'c1' }, body: { takeOver: false } });
    expect(screen.queryByRole('button', { name: 'Accepter' })).toBeNull();
  });

  it('takes a held licence from its holder only once this is ticked', async () => {
    const approve = vi
      .spyOn(sdk, 'adminLicenseClaimsControllerApprove')
      .mockResolvedValue(ok({ ...held, status: 'APPROVED' }));
    renderPage(held);
    const accept = await screen.findByRole('button', { name: 'Accepter' });
    expect(screen.getByRole('link', { name: 'Paul Durand' })).toHaveAttribute('href', '/users/u2');
    expect(accept).toBeDisabled();
    await user.click(screen.getByRole('checkbox', { name: 'Retirer cette licence à Paul Durand' }));
    await user.click(accept);
    expect(approve).toHaveBeenCalledWith({ path: { id: 'c1' }, body: { takeOver: true } });
  });

  it('refuses with a reason, required', async () => {
    const reject = vi
      .spyOn(sdk, 'adminLicenseClaimsControllerReject')
      .mockResolvedValue(ok({ ...pending, status: 'REJECTED', rejectionReason: 'ILLEGIBLE' }));
    renderPage(pending);
    const refuse = await screen.findByRole('button', { name: 'Refuser' });
    expect(refuse).toBeDisabled();
    await user.click(screen.getByRole('radio', { name: 'Document illisible' }));
    await user.click(refuse);
    expect(await screen.findByText('Demande refusée')).toBeInTheDocument();
    expect(reject).toHaveBeenCalledWith({ path: { id: 'c1' }, body: { reason: 'ILLEGIBLE' } });
  });

  it('shows why a decision failed', async () => {
    vi.spyOn(sdk, 'adminLicenseClaimsControllerApprove').mockResolvedValue({
      data: undefined,
      error: { statusCode: 409, message: 'Cette demande a déjà été traitée.' },
    } as never);
    renderPage(pending);
    await user.click(await screen.findByRole('button', { name: 'Accepter' }));
    expect(await screen.findByText('Cette demande a déjà été traitée.')).toBeInTheDocument();
  });

  it('shows a decision taken, without the attestation', async () => {
    renderPage({
      ...pending,
      status: 'REJECTED',
      hasDocument: false,
      licence: null,
      reviewedAt: '2026-12-23T10:00:00.000Z',
      reviewedBy: { id: 'a1', firstName: 'Ada', lastName: 'Admin' },
      rejectionReason: 'NAME_MISMATCH',
    });
    expect(
      await screen.findByText('Motif : Le nom ne correspond pas au compte'),
    ).toBeInTheDocument();
    expect(screen.getByText(/Traitée par : Ada Admin\./)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Afficher le document' })).toBeNull();
  });
});
