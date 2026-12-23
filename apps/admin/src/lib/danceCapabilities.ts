import type { AdminDanceDomainDto } from '../api/generated/types.gen';

export type DanceCapability = AdminDanceDomainDto['capabilities'][number];

/** Exactly the generated union: a capability added on the backend fails the typecheck. */
export const CAPABILITY_LABELS: Record<DanceCapability, string> = {
  COUPLE: 'Couples et partenariats',
  TEAM: 'Équipes et formations',
  PASSPORT: 'Passeport Danse',
  COMPETITION_LEVELS: 'Niveaux de compétition',
  TEMPO_PLAYER: 'Lecteur au tempo réglementaire',
  COMPETITION_SKATING: 'Compétitions au Skating System',
};

export const CAPABILITY_OPTIONS = Object.entries(CAPABILITY_LABELS).map(([value, label]) => ({
  value,
  label,
}));

export const isCapability = (value: string): value is DanceCapability => value in CAPABILITY_LABELS;
