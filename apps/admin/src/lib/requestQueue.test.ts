import type {
  AdminLicenseClaimListItemDto,
  AdminLicenseRenewalListItemDto,
  TrackCorrectionAdminDto,
} from '../api/generated/types.gen';
import {
  claimRequest,
  correctionRequest,
  isRequestKind,
  oldestFirst,
  oldestSentence,
  type PendingRequest,
  queueTitle,
  renewalRequest,
  waitingSince,
} from './requestQueue';

const renewal = {
  id: 'r1',
  createdAt: '2026-12-01T10:00:00.000Z',
  submittedAt: '2026-12-02T10:00:00.000Z',
  user: { id: 'u1', firstName: 'Ana', lastName: 'Rey', license: null },
  documents: [{ id: 'd1', type: 'MEDICAL_CERTIFICATE' }],
} as unknown as AdminLicenseRenewalListItemDto;

const request = (id: string, since: string): PendingRequest => ({
  id,
  since,
  kind: 'claims',
  to: `/license-claims/${id}`,
  title: id,
  detail: '',
});

describe('requests of the three queues', () => {
  it('reads a renewal from its submission date, or its creation date', () => {
    expect(renewalRequest(renewal)).toEqual({
      id: 'r1',
      kind: 'renewals',
      to: '/license-renewals/r1',
      title: 'Ana Rey',
      detail: 'Certificat médical ; pas de licence rattachée',
      since: '2026-12-02T10:00:00.000Z',
    });
    expect(renewalRequest({ ...renewal, submittedAt: null, documents: [] })).toMatchObject({
      detail: 'Aucun document ; pas de licence rattachée',
      since: '2026-12-01T10:00:00.000Z',
    });
  });

  it('says what the automatic reading of a licence proof found', () => {
    const claim = {
      id: 'k1',
      licenseNumber: '00481200',
      numberMatches: true,
      nameMatches: false,
      submittedAt: '2026-12-03T10:00:00.000Z',
      user: { id: 'u1', firstName: 'Ana', lastName: 'Rey' },
    } as AdminLicenseClaimListItemDto;
    expect(claimRequest(claim)).toMatchObject({
      to: '/license-claims/k1',
      detail: 'Licence 00481200 ; numéro retrouvé, nom non retrouvé',
    });
  });

  it('names the track and the proposed value of a correction', () => {
    const correction = {
      id: 'm1',
      reason: 'DANCE',
      createdAt: '2026-12-04T10:00:00.000Z',
      proposed: { title: null, artist: null, style: 'RUMBA', bpm: null, clashTimecodes: null },
      track: { title: 'Vent du sud', artist: 'Orchestre Belleville' },
    } as TrackCorrectionAdminDto;
    expect(correctionRequest(correction)).toMatchObject({
      to: '/moderation/m1',
      title: 'Vent du sud, Orchestre Belleville',
      detail: 'Danse RUMBA',
    });
  });

  it('puts the longest-waiting request first and keeps the input untouched', () => {
    const input = [
      request('b', '2026-12-05T10:00:00.000Z'),
      request('a', '2026-12-01T10:00:00.000Z'),
    ];
    expect(oldestFirst([...input, request('undated', '')]).map((r) => r.id)).toEqual([
      'undated',
      'a',
      'b',
    ]);
    expect(input[0].id).toBe('b');
  });

  it('counts the wait in Paris calendar days, not in blocks of 24 hours', () => {
    const now = new Date('2026-12-27T08:00:00.000Z');
    expect(waitingSince('2026-12-27T07:00:00.000Z', now)).toBe('aujourd’hui');
    // 23:30 UTC on the 26th is already the 27th in Paris.
    expect(waitingSince('2026-12-26T23:30:00.000Z', now)).toBe('aujourd’hui');
    expect(waitingSince('2026-12-26T22:30:00.000Z', now)).toBe('hier');
    expect(waitingSince('2026-12-20T10:00:00.000Z', now)).toBe('depuis 7 jours');
    expect(waitingSince('', now)).toBe('');
  });

  it('says how long the oldest request has waited', () => {
    const now = new Date('2026-12-27T08:00:00.000Z');
    expect(oldestSentence('2026-12-26T10:00:00.000Z', now)).toBe(
      'La plus ancienne est arrivée hier.',
    );
    expect(oldestSentence('2026-12-23T10:00:00.000Z', now)).toBe(
      'La plus ancienne attend depuis 4 jours.',
    );
  });

  it('agrees the title with the count', () => {
    expect(queueTitle(0)).toBe('Aucune demande à traiter');
    expect(queueTitle(1)).toBe('1 demande attend votre décision');
    expect(queueTitle(12)).toBe('12 demandes attendent votre décision');
  });

  it('recognises the kinds of the URL filter', () => {
    expect(isRequestKind('claims')).toBe(true);
    expect(isRequestKind('toString')).toBe(false);
    expect(isRequestKind(null)).toBe(false);
  });
});
