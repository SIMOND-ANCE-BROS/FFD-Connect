import type {
  AdminLicenseClaimListItemDto,
  AdminLicenseRenewalListItemDto,
  AdminPartnerPhotoDto,
  AdminPartnerReportDto,
  TrackCorrectionAdminDto,
} from '../api/generated/types.gen';
import { readingSummary } from './licenseClaims';
import { formatLicenseValidUntil } from './licenseDate';
import { DOCUMENT_LABELS } from './licenseRenewals';
import { proposalSummary } from './moderation';
import { parisDaysBetween, parseInstant } from './parisDate';
import { REPORT_REASON_LABELS } from './partnerSearch';

/** The queues an administrator decides on, shown together on the home page (#1418). */
export type RequestKind = 'renewals' | 'claims' | 'corrections' | 'photos' | 'reports';

export const REQUEST_KINDS: Record<
  RequestKind,
  { /** Filter button. */ filter: string; /** One request. */ one: string; listPath: string }
> = {
  renewals: { filter: 'Renouvellements', one: 'Renouvellement', listPath: '/license-renewals' },
  claims: { filter: 'Preuves de licence', one: 'Preuve de licence', listPath: '/license-claims' },
  corrections: { filter: 'Musiques', one: 'Correction de musique', listPath: '/moderation' },
  photos: { filter: 'Photos', one: 'Photo à vérifier', listPath: '/partner-search' },
  reports: {
    filter: 'Signalements',
    one: 'Signalement',
    listPath: '/partner-search?tab=reports',
  },
};

export const REQUEST_KIND_LIST = Object.keys(REQUEST_KINDS) as RequestKind[];

export const isRequestKind = (value: string | null): value is RequestKind =>
  REQUEST_KIND_LIST.some((kind) => kind === value);

export interface PendingRequest {
  id: string;
  kind: RequestKind;
  /** Page where the request is decided. */
  to: string;
  /** Who or what the request is about. */
  title: string;
  /** What is known before opening it: never the content of a document. */
  detail: string;
  /** ISO instant the request entered the queue. */
  since: string;
}

export function renewalRequest(r: AdminLicenseRenewalListItemDto): PendingRequest {
  const documents = r.documents
    .map((d, i) => (i === 0 ? DOCUMENT_LABELS[d.type] : DOCUMENT_LABELS[d.type].toLowerCase()))
    .join(', ');
  const license = r.user.license
    ? `licence valable jusqu’au ${formatLicenseValidUntil(r.user.license.validUntil)}`
    : 'pas de licence rattachée';
  return {
    id: r.id,
    kind: 'renewals',
    to: `/license-renewals/${r.id}`,
    title: `${r.user.firstName} ${r.user.lastName}`,
    detail: `${documents || 'Aucun document'} ; ${license}`,
    since: r.submittedAt ?? r.createdAt,
  };
}

export function claimRequest(c: AdminLicenseClaimListItemDto): PendingRequest {
  return {
    id: c.id,
    kind: 'claims',
    to: `/license-claims/${c.id}`,
    title: `${c.user.firstName} ${c.user.lastName}`,
    detail: `Licence ${c.licenseNumber} ; ${readingSummary(c).toLowerCase()}`,
    since: c.submittedAt ?? '',
  };
}

export function correctionRequest(c: TrackCorrectionAdminDto): PendingRequest {
  return {
    id: c.id,
    kind: 'corrections',
    to: `/moderation/${c.id}`,
    title: `${c.track.title}, ${c.track.artist}`,
    detail: proposalSummary(c.proposed, c.reason),
    since: c.createdAt,
  };
}

export function photoRequest(p: AdminPartnerPhotoDto): PendingRequest {
  return {
    id: p.id,
    kind: 'photos',
    to: '/partner-search',
    title: `${p.user.firstName} ${p.user.lastName}`,
    detail: 'Recherche de partenaire',
    since: p.createdAt,
  };
}

export function reportRequest(r: AdminPartnerReportDto): PendingRequest {
  return {
    id: r.id,
    kind: 'reports',
    to: `/partner-search/reports/${r.id}`,
    title: `${r.reported.firstName} ${r.reported.lastName}`,
    detail: `Recherche de partenaire ; ${REPORT_REASON_LABELS[r.reason].toLowerCase()}`,
    since: r.createdAt,
  };
}

/** Longest-waiting first, whatever the queue; a request without a date comes first. */
export function oldestFirst(requests: readonly PendingRequest[]): PendingRequest[] {
  const time = (r: PendingRequest) => parseInstant(r.since)?.getTime() ?? 0;
  return [...requests].sort((a, b) => time(a) - time(b));
}

/** « aujourd’hui », « hier », « depuis 4 jours »; nothing without a date. */
export function waitingSince(since: string, now: Date = new Date()): string {
  const date = parseInstant(since);
  if (!date) return '';
  const days = parisDaysBetween(date, now);
  if (days <= 0) return 'aujourd’hui';
  return days === 1 ? 'hier' : `depuis ${days} jours`;
}

/** Line under the title of the home page: how long the oldest request has waited. */
export function oldestSentence(since: string, now: Date = new Date()): string {
  const wait = waitingSince(since, now);
  if (!wait.startsWith('depuis')) return `La plus ancienne est arrivée ${wait}.`;
  return `La plus ancienne attend ${wait}.`;
}

/** Title of the home page. */
export function queueTitle(total: number): string {
  if (total === 0) return 'Aucune demande à traiter';
  return total === 1
    ? '1 demande attend votre décision'
    : `${total} demandes attendent votre décision`;
}
