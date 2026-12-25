/**
 * Disciplines de la danse sportive : valeurs stockées, saisies reconnues et
 * libellés (#1024, ADR-0026).
 *
 * Seule copie de ce vocabulaire pour le backend, l'app et le back-office. Il
 * accompagne les colonnes texte (`Event.category`, `User.category`) et
 * disparaît avec elles (#1029) ; une autre famille de danses vient du
 * référentiel (`GET /disciplines`), jamais d'une liste dans le code.
 */

/** Values stored in `Event.category` and `User.category`. */
export const DISCIPLINES = ['Latin', 'Standard', 'Ten Dance'] as const;

export type Discipline = (typeof DISCIPLINES)[number];

/** Families of five dances, in competition order; « Ten Dance » is both of them. */
export const DANCE_FAMILIES = ['Standard', 'Latin'] as const satisfies readonly Discipline[];

export type DanceFamily = (typeof DANCE_FAMILIES)[number];

/** Whether a discipline is a single family, i.e. not « Ten Dance ». */
export function isDanceFamily(value: string | null | undefined): value is DanceFamily {
  return (DANCE_FAMILIES as readonly (string | null | undefined)[]).includes(value);
}

/** French label of each discipline. Never a value to store or send. */
export const DISCIPLINE_LABELS: Readonly<Record<Discipline, string>> = {
  Latin: 'Latines',
  Standard: 'Standards',
  'Ten Dance': '10 danses',
};

/** Known spellings, in lowercase without accents, spaces nor punctuation. */
const DISCIPLINE_BY_ALIAS: ReadonlyMap<string, Discipline> = new Map<string, Discipline>([
  ['latin', 'Latin'],
  ['latins', 'Latin'],
  ['latine', 'Latin'],
  ['latines', 'Latin'],
  ['standard', 'Standard'],
  ['standards', 'Standard'],
  ['tendance', 'Ten Dance'],
  ['tendances', 'Ten Dance'],
  ['10dance', 'Ten Dance'],
  ['10dances', 'Ten Dance'],
  ['10danse', 'Ten Dance'],
  ['10danses', 'Ten Dance'],
  ['dixdanses', 'Ten Dance'],
]);

/** Maps any known spelling of a discipline to its stored value, else null. */
export function normalizeDiscipline(value: string | null | undefined): Discipline | null {
  if (!value) return null;
  const key = value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
  return DISCIPLINE_BY_ALIAS.get(key) ?? null;
}

/**
 * French label for a discipline value: "Latin" → "Latines", "STANDARD" →
 * "Standards", "Ten Dance" / "10 danses" → "10 danses". An unknown value is
 * returned unchanged; null and undefined become an empty string.
 */
export function formatDiscipline(value: string | null | undefined): string {
  const discipline = normalizeDiscipline(value);
  return discipline ? DISCIPLINE_LABELS[discipline] : (value ?? '');
}
