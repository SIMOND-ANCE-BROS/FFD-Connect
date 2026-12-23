/**
 * Règles de tempo d'une danse (ADR-0026, #1028) : reconnaître la danse d'un
 * morceau et convertir un BPM en MPM (mesures par minute).
 *
 * Les danses ne sont PAS listées ici : elles viennent du référentiel (table
 * `Dance`, servie par `GET /disciplines`). Ajouter une danse ne demande donc
 * aucun code.
 */
export interface DanceTempo {
  /** Code stable, ex. VALSE_LENTE. */
  code: string;
  /** Libellé affiché et enregistré comme style d'un morceau. */
  label: string;
  /** Plage de BPM brute attendue pour cette danse, bornes comprises. */
  bpmMin: number;
  bpmMax: number;
  /** Temps par mesure. */
  beatsPerMeasure: number;
  /** Mots reconnus n'importe où dans un style, normalisés (« slowfox »). */
  keywords: readonly string[];
  /** Styles reconnus seulement en entier, normalisés (« fox », « valse »). */
  aliases: readonly string[];
}

/** Ce qui suffit à reconnaître une danse. */
export type DanceNames = Pick<DanceTempo, 'label' | 'keywords' | 'aliases'>;

/** Minuscules, sans accents ni caractère non alphanumérique. */
function normalize(text: string): string {
  return text
    .normalize('NFD')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
}

/**
 * Danse d'un style saisi librement, ou null si aucune n'est reconnue. Un
 * style entier (libellé ou alias) l'emporte ; sinon le mot reconnu le plus
 * long, pour qu'un nom précis passe avant un nom plus général.
 */
export function findDance<T extends DanceNames>(
  style: string | null | undefined,
  dances: readonly T[],
): T | null {
  const text = normalize(style ?? '');
  if (!text) return null;
  const exact = dances.find((d) => normalize(d.label) === text || d.aliases.includes(text));
  if (exact) return exact;
  let best: T | null = null;
  let bestLength = 0;
  for (const dance of dances) {
    for (const keyword of dance.keywords) {
      if (keyword.length > bestLength && text.includes(keyword)) {
        best = dance;
        bestLength = keyword.length;
      }
    }
  }
  return best;
}

/**
 * La détection donne souvent la moitié ou le double du vrai tempo : on garde
 * l'octave (×2, ÷2, ×4, ÷4 ou inchangé) la plus proche du centre de la plage.
 */
function toDanceOctave(bpm: number, { bpmMin, bpmMax }: DanceTempo): number {
  const center = (bpmMin + bpmMax) / 2;
  return [bpm, bpm * 2, bpm / 2, bpm * 4, bpm / 4].reduce((best, candidate) =>
    Math.abs(candidate - center) < Math.abs(best - center) ? candidate : best,
  );
}

/**
 * BPM brut détecté → MPM. 0 (« MPM inconnu ») sans danse reconnue : un BPM
 * brut ne doit jamais être présenté comme un MPM (#338).
 */
export function mpmFromRawBpm(
  rawBpm: number,
  style: string | null | undefined,
  dances: readonly DanceTempo[],
): number {
  const dance = rawBpm > 0 ? findDance(style, dances) : null;
  return dance ? Math.round(toDanceOctave(rawBpm, dance) / dance.beatsPerMeasure) : 0;
}

/**
 * Tempo saisi à la main → MPM : une valeur dans la plage de BPM de la danse
 * est un BPM tapé à la place d'un MPM (87 pour une valse lente) et est
 * convertie. Toute autre valeur, ou une danse inconnue, est gardée.
 */
export function mpmFromTypedTempo(
  tempo: number,
  style: string | null | undefined,
  dances: readonly DanceTempo[],
): number {
  const dance = findDance(style, dances);
  if (!dance || tempo < dance.bpmMin || tempo > dance.bpmMax) return tempo;
  return Math.round(tempo / dance.beatsPerMeasure);
}

/**
 * MPM écrit par une modification de morceau, ou undefined si elle n'y touche
 * pas : le tempo saisi l'emporte, sinon un changement de danse le recalcule
 * depuis le BPM brut. Même règle pour le serveur et l'aperçu du back-office.
 */
export function mpmForPatch(
  rawBpm: number,
  patch: { bpm?: number; style?: string },
  currentStyle: string | null | undefined,
  dances: readonly DanceTempo[],
): number | undefined {
  if (patch.bpm !== undefined) {
    return mpmFromTypedTempo(patch.bpm, patch.style ?? currentStyle, dances);
  }
  return patch.style && rawBpm > 0 ? mpmFromRawBpm(rawBpm, patch.style, dances) : undefined;
}
