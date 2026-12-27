import { Notifications } from '@mantine/notifications';
import { screen, waitFor, within } from '@testing-library/react';
import { type UserEvent } from '@testing-library/user-event';
import { Route, Routes } from 'react-router';
import { vi } from 'vitest';
import * as sdk from '../api/generated/sdk.gen';
import { fill, renderWithProviders, setupUser } from '../test/render';
import { LicenseRenewalDetailPage } from './LicenseRenewalDetailPage';

let user: UserEvent;

const pending = {
  id: 'r1',
  status: 'PENDING',
  createdAt: '2026-10-08T08:00:00.000Z',
  submittedAt: '2026-10-08T09:00:00.000Z',
  reviewedAt: null,
  user: {
    id: 'u1',
    firstName: 'Eva',
    lastName: 'Martin',
    license: { number: 'FFD-123', validUntil: '2026-08-31T21:59:59.999Z' },
  },
  reviewedBy: null,
  decidedAutomatically: false,
  rejectionReason: null,
  reviewComment: null,
  documents: [
    {
      id: 'd1',
      type: 'MEDICAL_CERTIFICATE',
      createdAt: '2026-10-08T08:30:00.000Z',
      ocr: { isApte: false, date: '2026-09-01', doctorName: 'Dr Durand' },
    },
    {
      id: 'd2',
      type: 'LICENSE_CERTIFICATE',
      createdAt: '2026-10-08T08:40:00.000Z',
      ocr: { licenseNumber: 'FFD-777' },
    },
  ],
  renewsUntil: '2027-08-31T21:59:59.999Z',
  history: [
    {
      id: 'r0',
      status: 'REJECTED',
      createdAt: '2025-09-01T08:00:00.000Z',
      submittedAt: '2025-09-01T09:00:00.000Z',
      reviewedAt: '2025-09-02T09:00:00.000Z',
    },
  ],
};

const rejected = {
  ...pending,
  status: 'REJECTED',
  reviewedAt: '2026-10-09T14:30:00.000Z',
  reviewedBy: { id: 'a1', firstName: 'Gabin', lastName: 'S' },
  rejectionReason: 'CERTIFICATE_TOO_OLD',
  reviewComment: 'Merci de déposer un certificat récent',
  renewsUntil: null,
  documents: pending.documents.map((d) => ({ ...d, ocr: null })),
};

const ok = (data: unknown) => ({ data, error: undefined });

function renderPage(item: object, queue: string[] = [], route = '/license-renewals/r1') {
  const detail = vi
    .spyOn(sdk, 'adminLicenseRenewalsControllerDetail')
    .mockResolvedValue(ok(item) as never);
  const list = vi.spyOn(sdk, 'adminLicenseRenewalsControllerList').mockResolvedValue(
    ok({
      data: queue.map((id) => ({ ...pending, id })),
      meta: { total: queue.length, skip: 0, take: 2, hasMore: false },
    }) as never,
  );
  renderWithProviders(
    <>
      <Notifications />
      <Routes>
        <Route path="/license-renewals/:id" element={<LicenseRenewalDetailPage />} />
        <Route path="/" element={<p>home page</p>} />
      </Routes>
    </>,
    { route },
  );
  return { detail, list };
}

describe('LicenseRenewalDetailPage', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    user = setupUser();
  });

  it('shows the OCR readings as hints, never as a verdict, and loads no document by itself', async () => {
    const file = vi.spyOn(sdk, 'adminLicenseRenewalsControllerDocumentFile');
    renderPage(pending);
    expect(await screen.findByRole('heading', { name: 'Eva Martin' })).toBeInTheDocument();
    expect(screen.getByText(/Indices lus automatiquement, à vérifier/)).toBeInTheDocument();
    expect(screen.getByText('Aptitude lue : non')).toBeInTheDocument();
    expect(screen.getByText('Médecin lu : Dr Durand')).toBeInTheDocument();
    expect(screen.getByRole('cell', { name: 'FFD-777' })).toBeInTheDocument();
    expect(screen.getByText('Le numéro lu est différent de celui de l’app.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Afficher le document' })).toBeInTheDocument();
    await user.click(screen.getByRole('tab', { name: 'Attestation de licence' }));
    expect(screen.getByRole('button', { name: 'Afficher le document' })).toBeInTheDocument();
    expect(file).not.toHaveBeenCalled();
    expect(screen.getByText(/Refusée · soumise le 01\/09\/2025/)).toBeInTheDocument();
  });

  it('keeps the current number by default: nothing is sent, the licence keeps it', async () => {
    renderPage(pending);
    const approve = vi
      .spyOn(sdk, 'adminLicenseRenewalsControllerApprove')
      .mockResolvedValue(ok({ ...pending, status: 'APPROVED', renewsUntil: null }) as never);
    expect(await screen.findByLabelText('Numéro de licence')).toHaveValue('FFD-123');
    expect(
      screen.getByText('Approuver renouvelle la licence n° FFD-123 jusqu’au 31/08/2027.'),
    ).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Approuver' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    await waitFor(() => expect(approve).toHaveBeenCalledWith({ path: { id: 'r1' }, body: {} }));
  });

  it('approves with a number corrected by the admin, and says it replaces the current one', async () => {
    renderPage(pending);
    const approve = vi
      .spyOn(sdk, 'adminLicenseRenewalsControllerApprove')
      .mockResolvedValue(ok({ ...pending, status: 'APPROVED', renewsUntil: null }) as never);
    const number = await screen.findByLabelText('Numéro de licence');
    await fill(user, number, 'FFD-778');
    await user.click(screen.getByRole('button', { name: 'Approuver' }));
    const dialog = await screen.findByRole('dialog');
    expect(
      within(dialog).getByText('La licence n° FFD-778 sera renouvelée jusqu’au 31/08/2027.'),
    ).toBeInTheDocument();
    expect(within(dialog).getByText('Le numéro passera de FFD-123 à FFD-778.')).toBeInTheDocument();
    await user.click(
      within(dialog).getByRole('button', { name: 'Changer le numéro et approuver' }),
    );
    await waitFor(() =>
      expect(approve).toHaveBeenCalledWith({
        path: { id: 'r1' },
        body: { licenseNumber: 'FFD-778' },
      }),
    );
    // Mantine's notifications store is global: an earlier test's toast may linger.
    expect((await screen.findAllByText('Renouvellement approuvé')).length).toBeGreaterThan(0);
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Approuver' })).toBeNull());
  });

  it('confirms a number read automatically when the account has no licence yet', async () => {
    renderPage({ ...pending, user: { ...pending.user, license: null } });
    const approve = vi
      .spyOn(sdk, 'adminLicenseRenewalsControllerApprove')
      .mockResolvedValue(ok({ ...pending, status: 'APPROVED' }) as never);
    expect(await screen.findByLabelText('Numéro de licence')).toHaveValue('FFD-777');
    await user.click(screen.getByRole('button', { name: 'Approuver' }));
    const dialog = await screen.findByRole('dialog', { name: 'Confirmer le numéro de licence ?' });
    expect(approve).not.toHaveBeenCalled();
    await user.click(within(dialog).getByRole('button', { name: 'Confirmer et approuver' }));
    await waitFor(() =>
      expect(approve).toHaveBeenCalledWith({
        path: { id: 'r1' },
        body: { licenseNumber: 'FFD-777' },
      }),
    );
  });

  it('keeps the keyboard focus when opening and leaving the refusal', async () => {
    renderPage(pending);
    await user.click(await screen.findByRole('button', { name: 'Refuser' }));
    expect(screen.getByRole('radio', { name: 'Document illisible' })).toHaveFocus();
    await user.click(screen.getByRole('button', { name: 'Annuler' }));
    expect(screen.getByRole('button', { name: 'Refuser' })).toHaveFocus();
  });

  it('cannot refuse without a reason, and warns against any medical detail', async () => {
    renderPage(pending);
    const reject = vi
      .spyOn(sdk, 'adminLicenseRenewalsControllerReject')
      .mockResolvedValue(ok(rejected) as never);
    expect(await screen.findByRole('button', { name: 'Approuver' })).toBeInTheDocument();
    expect(screen.queryByRole('radio')).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Refuser' }));
    const refuse = screen.getByRole('button', { name: 'Confirmer le refus' });
    expect(refuse).toBeDisabled();
    expect(screen.getByText(/Ne saisissez aucun détail médical/)).toBeInTheDocument();
    await user.click(screen.getByRole('radio', { name: 'Certificat trop ancien' }));
    await fill(
      user,
      screen.getByLabelText('Commentaire au licencié (facultatif)'),
      '  Merci de déposer un certificat récent  ',
    );
    await user.click(refuse);
    await waitFor(() =>
      expect(reject).toHaveBeenCalledWith({
        path: { id: 'r1' },
        body: { reason: 'CERTIFICATE_TOO_OLD', comment: 'Merci de déposer un certificat récent' },
      }),
    );
  });

  it('409 « number taken »: the error stays in the dialog, the request is not reloaded', async () => {
    const { detail } = renderPage(pending);
    vi.spyOn(sdk, 'adminLicenseRenewalsControllerApprove').mockResolvedValue({
      data: undefined,
      error: {
        statusCode: 409,
        message: 'Ce numéro de licence est déjà attribué à un autre compte.',
      },
    } as never);
    const number = await screen.findByLabelText('Numéro de licence');
    await fill(user, number, 'FFD-999');
    await user.click(screen.getByRole('button', { name: 'Approuver' }));
    const dialog = await screen.findByRole('dialog');
    await user.click(
      within(dialog).getByRole('button', { name: 'Changer le numéro et approuver' }),
    );
    expect(
      await within(dialog).findByText('Ce numéro de licence est déjà attribué à un autre compte.'),
    ).toBeInTheDocument();
    expect(detail).toHaveBeenCalledTimes(1);
  });

  it('409: shows the message and reloads the request', async () => {
    const { detail } = renderPage(pending);
    vi.spyOn(sdk, 'adminLicenseRenewalsControllerApprove').mockResolvedValue({
      data: undefined,
      error: { statusCode: 409, message: 'Cette demande a déjà été traitée.' },
    } as never);
    await user.click(await screen.findByRole('button', { name: 'Approuver' }));
    expect(await screen.findByText('Cette demande a déjà été traitée.')).toBeInTheDocument();
    await waitFor(() => expect(detail).toHaveBeenCalledTimes(2));
  });

  it('opens the next pending request after a decision, with the filters of the list', async () => {
    const { detail, list } = renderPage(
      pending,
      ['r1', 'r2'],
      '/license-renewals/r1?f.name=contains%3Aeva',
    );
    vi.spyOn(sdk, 'adminLicenseRenewalsControllerApprove').mockResolvedValue(
      ok({ ...pending, status: 'APPROVED' }) as never,
    );
    await user.click(await screen.findByRole('button', { name: 'Approuver' }));
    // The decided request may still be in the list: it is never opened again.
    await waitFor(() => expect(detail).toHaveBeenLastCalledWith({ path: { id: 'r2' } }));
    expect(list).toHaveBeenCalledWith({
      query: expect.objectContaining({ status: 'PENDING', take: 20, skip: 0 }),
    });
    expect(JSON.stringify(list.mock.calls)).toContain('eva');
    expect(await screen.findByRole('button', { name: 'Approuver' })).toBeInTheDocument();
  });

  it('goes back to the home page once the queue is empty', async () => {
    renderPage(pending, ['r1']);
    vi.spyOn(sdk, 'adminLicenseRenewalsControllerApprove').mockResolvedValue(
      ok({ ...pending, status: 'APPROVED' }) as never,
    );
    await user.click(await screen.findByRole('button', { name: 'Approuver' }));
    expect(await screen.findByText('home page')).toBeInTheDocument();
  });

  it('stays on the decided request when the queue cannot be read', async () => {
    const { list } = renderPage(pending);
    list.mockResolvedValue({ data: undefined, error: { statusCode: 500 } } as never);
    vi.spyOn(sdk, 'adminLicenseRenewalsControllerReject').mockResolvedValue(ok(rejected) as never);
    await user.click(await screen.findByRole('button', { name: 'Refuser' }));
    await user.click(screen.getByRole('radio', { name: 'Certificat trop ancien' }));
    await user.click(screen.getByRole('button', { name: 'Confirmer le refus' }));
    expect(await screen.findByText('Motif : Certificat trop ancien')).toBeInTheDocument();
    expect(screen.queryByText('home page')).toBeNull();
  });

  it('a decided request is read-only: decision, reason, comment, no document', async () => {
    renderPage(rejected);
    expect(await screen.findByText(/Refusée par Gabin S le 09\/10\/2026/)).toBeInTheDocument();
    expect(screen.getByText('Motif : Certificat trop ancien')).toBeInTheDocument();
    expect(
      screen.getByText('Commentaire : Merci de déposer un certificat récent'),
    ).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Refuser' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Afficher le document' })).toBeNull();
  });

  it('a refusal whose administrator was deleted is never automatic (#524)', async () => {
    renderPage({ ...rejected, reviewedBy: null });
    expect(
      await screen.findByText(/Refusée par un administrateur supprimé le 09\/10\/2026/),
    ).toBeInTheDocument();
  });

  it('an automatic approval from before #271 says so (#524)', async () => {
    renderPage({
      ...rejected,
      status: 'APPROVED',
      reviewedBy: null,
      decidedAutomatically: true,
      rejectionReason: null,
      reviewComment: null,
    });
    expect(
      await screen.findByText(/Approuvée par la validation automatique le 09\/10\/2026/),
    ).toBeInTheDocument();
  });
});
