/**
 * Package shared pour FFD Connect
 *
 * Types et utilitaires partagés entre le backend et le client (Expo/React Native).
 */

export type { ID, ApiErrorResponse } from './types';
export { DANCE_CAPABILITIES, isDanceCapability } from './discipline';
export type { DanceCapability } from './discipline';
export {
  DANCE_FAMILIES,
  DISCIPLINES,
  DISCIPLINE_LABELS,
  formatDiscipline,
  normalizeDiscipline,
  isDanceFamily,
} from './discipline-names';
export type { DanceFamily, Discipline } from './discipline-names';
export { findDance, mpmForPatch, mpmFromRawBpm, mpmFromTypedTempo } from './dance-tempo';
export type { DanceNames, DanceTempo } from './dance-tempo';
export type {
  ApiCompetition,
  ApiEvent,
  ApiRegistration,
  ApiResult,
  ApiScheduleItem,
  CompetitionEventsSource,
  CompetitionStatus,
  EventType,
  PaginatedResponse,
  PassportLevel,
  RegistrationStatus,
  ScheduleItemType,
} from './types/competition';
export type {
  BookingStatus,
  CompetitionType,
  LicenseRenewalDocumentType,
  LicenseRenewalStatus,
  PartnershipStatus,
  UserRole,
} from './types/user';
