/**
 * Pure logic of the competition mode ("Programme de tours"): dance matching,
 * playlist generation (rounds of Standard / Latin groups), validation and the French MC
 * announcements. No React, no audio — fully unit-testable.
 */
import type { TrackData } from "../../player/context/PlayerContext";
import {
  createDefaultConfig,
  createRound,
  createRoundId,
  DANCES,
  MAX_ROUND_GROUPS,
  MIN_ROUND_GROUPS,
  type Category,
  type PerformanceConfig,
  type PlaylistItem,
  type RoundConfig,
} from "../../../stores/performance.store";
import {
  OFFICIAL_DANCE_ORDER,
  resolveCategoryOrder,
  type DanceOrder,
} from "../../../stores/danceOrder.store";
import { fnv1aHash } from "../../../utils/stableHash";
import { formatDiscipline } from "../../../utils/discipline";
import { isTempoCompliant, tempoRange } from "./competitionTempo";
import { findDance, type DanceNames } from "@ffd-connect/shared";

// --- Dances -----------------------------------------------------------------

/**
 * The ten dances of a competition round are fixed by the regulations, so this
 * mode keeps its own names (it must also run offline). The recognition words
 * equal the catalog's for these dances (checked by competitionProgram tests).
 */
interface DanceInfo extends DanceNames {
  /** French display name (also spoken, unless `spoken` overrides it). */
  label: string;
  /**
   * Spelling fed to the TTS when the label is mispronounced by the French
   * neural voice (e.g. « Jive » spelled out J-I-V-E). Speech only: never
   * displayed.
   */
  spoken?: string;
  /** Grammatical gender of the dance name in French ("la Samba", "le Tango"). */
  feminine: boolean;
}

const DANCE_INFO: Partial<Record<string, DanceInfo>> = {
  "Valse Lente": {
    label: "Valse lente",
    feminine: true,
    keywords: ["valselente", "valseanglaise", "slowwaltz"],
    aliases: ["waltz", "valse"],
  },
  Tango: { label: "Tango", feminine: false, keywords: ["tango"], aliases: [] },
  "Valse Viennoise": {
    label: "Valse viennoise",
    feminine: true,
    keywords: ["vienn", "valserapide"],
    aliases: [],
  },
  "Slow Fox": {
    label: "Slow fox",
    feminine: false,
    keywords: ["slowfox", "foxtrot"],
    aliases: ["fox"],
  },
  Quickstep: {
    label: "Quickstep",
    feminine: false,
    keywords: ["quickstep"],
    aliases: [],
  },
  Samba: { label: "Samba", feminine: true, keywords: ["samba"], aliases: [] },
  "Cha-Cha-Cha": {
    label: "Cha-cha-cha",
    feminine: false,
    keywords: ["chacha"],
    aliases: [],
  },
  Rumba: { label: "Rumba", feminine: true, keywords: ["rumba"], aliases: [] },
  "Paso Doble": {
    label: "Paso doble",
    feminine: false,
    keywords: ["paso"],
    aliases: [],
  },
  Jive: {
    label: "Jive",
    spoken: "Jaïve",
    feminine: false,
    keywords: ["jive"],
    aliases: [],
  },
};

const RECOGNISED_DANCES: readonly DanceInfo[] = Object.values(
  DANCE_INFO,
).filter((info) => info !== undefined);

export const CATEGORY_LABELS: Record<Category, string> = {
  Standard: formatDiscipline("Standard"),
  Latin: formatDiscipline("Latin"),
};

export const danceLabel = (dance: string): string =>
  DANCE_INFO[dance]?.label ?? dance;

/** Name of the dance as the announcer must say it (TTS input only). */
export const spokenDanceName = (dance: string): string =>
  DANCE_INFO[dance]?.spoken ?? danceLabel(dance);

export const isPasoDoble = (dance: string): boolean =>
  dance.toLowerCase().includes("paso");

/** True when a library track `style` corresponds to the canonical dance. */
export const trackMatchesDance = (
  style: string | undefined,
  dance: string,
): boolean => {
  if (!style) return false;
  const info = DANCE_INFO[dance];
  // The library stores "Valse Viennoise", "Cha-cha", "Slowfox"… so a plain
  // substring match on the UI label is not enough: the style goes through
  // the dance recognition shared with the server (findDance).
  if (info) return findDance(style, RECOGNISED_DANCES) === info;
  const clean = (v: string) => v.toLowerCase().replace(/[^a-z]/g, "");
  return clean(style) === clean(dance);
};

/** Legacy + current heuristics for "pause music" tracks. */
export const isAmbianceTrack = (t: TrackData): boolean =>
  t.style?.toLowerCase() === "ambiance" ||
  t.title.toLowerCase().includes("ambiance") ||
  t.artist.toLowerCase().includes("ambiance");

const COMPETITION_DANCES: readonly string[] = [
  ...DANCES.Standard,
  ...DANCES.Latin,
];

/**
 * Competition pool: tracks of a competition dance whose original tempo is in
 * that dance's regulation range (see competitionTempo). Apply BEFORE
 * selectPasoPool so its « 3 clashs » fallback only sees in-range Paso tracks.
 */
export const selectTempoCompliant = (tracks: TrackData[]): TrackData[] =>
  tracks.filter((t) => {
    const matched = COMPETITION_DANCES.filter((d) =>
      trackMatchesDance(t.style, d),
    );
    return matched.length > 0 && matched.every((d) => isTempoCompliant(t, d));
  });

// --- Rounds -----------------------------------------------------------------

/**
 * Keeps the dances of the category, sorted by the configured order of the
 * category (official order by default). Unknown dances are dropped.
 */
export const sortDances = (
  category: Category,
  dances: readonly string[],
  order: DanceOrder = OFFICIAL_DANCE_ORDER,
): string[] =>
  resolveCategoryOrder(category, order[category]).filter((d) =>
    dances.includes(d),
  );

/** Moves the dance at `from` to `to` (clamped) — pure, for the order editor. */
export const moveDance = (
  order: readonly string[],
  from: number,
  to: number,
): string[] => {
  const next = [...order];
  if (from < 0 || from >= next.length) return next;
  const target = Math.max(0, Math.min(next.length - 1, to));
  const [dance] = next.splice(from, 1);
  next.splice(target, 0, dance);
  return next;
};

/** Categories danced in the round, in order of first appearance. */
export const roundCategories = (round: Pick<RoundConfig, "groups">) =>
  round.groups.filter((c, i) => round.groups.indexOf(c) === i);

/**
 * Enforces the round invariants (group count bounds, known dances sorted by
 * the category's configured order — official order by default).
 */
export const normalizeRound = (
  round: RoundConfig,
  order: DanceOrder = OFFICIAL_DANCE_ORDER,
): RoundConfig => ({
  ...round,
  groups:
    round.groups.length >= MIN_ROUND_GROUPS
      ? round.groups.slice(0, MAX_ROUND_GROUPS)
      : ["Latin"],
  dances: {
    Standard: sortDances("Standard", round.dances.Standard, order),
    Latin: sortDances("Latin", round.dances.Latin, order),
  },
});

// --- Programme edition (pure updaters for setConfig) ------------------------

type RoundPatch = (round: RoundConfig) => RoundConfig;

const patchRound =
  (id: string, patch: RoundPatch) =>
  (cfg: PerformanceConfig): PerformanceConfig => ({
    ...cfg,
    rounds: cfg.rounds.map((r) => (r.id === id ? normalizeRound(patch(r)) : r)),
  });

/** New round = same groups and dances as the previous one, as a Passage. */
export const addRound = (cfg: PerformanceConfig): PerformanceConfig => {
  const last = cfg.rounds[cfg.rounds.length - 1] as RoundConfig | undefined;
  const round = createRound("Latin", "Round");
  return {
    ...cfg,
    rounds: [
      ...cfg.rounds,
      last
        ? {
            ...round,
            groups: [...last.groups],
            dances: {
              Standard: [...last.dances.Standard],
              Latin: [...last.dances.Latin],
            },
          }
        : round,
    ],
  };
};

/** Removes a round — the programme always keeps at least one. */
export const removeRound =
  (id: string) =>
  (cfg: PerformanceConfig): PerformanceConfig =>
    cfg.rounds.length <= 1
      ? cfg
      : { ...cfg, rounds: cfg.rounds.filter((r) => r.id !== id) };

export const setRoundType = (id: string, type: RoundConfig["type"]) =>
  patchRound(id, (r) => ({ ...r, type }));

/** Adds a group at the end, of the same category as the last one. */
export const addGroup = (id: string) =>
  patchRound(id, (r) =>
    r.groups.length >= MAX_ROUND_GROUPS
      ? r
      : { ...r, groups: [...r.groups, r.groups[r.groups.length - 1]] },
  );

/** Removes a group — a round always keeps at least one. */
export const removeGroup = (id: string, index: number) =>
  patchRound(id, (r) =>
    r.groups.length <= MIN_ROUND_GROUPS
      ? r
      : { ...r, groups: r.groups.filter((_, i) => i !== index) },
  );

export const setGroupCategory = (
  id: string,
  index: number,
  category: Category,
) =>
  patchRound(id, (r) => ({
    ...r,
    groups: r.groups.map((c, i) => (i === index ? category : c)),
  }));

export const toggleRoundDance = (
  id: string,
  category: Category,
  dance: string,
) =>
  patchRound(id, (r) => {
    const list = r.dances[category];
    return {
      ...r,
      dances: {
        ...r.dances,
        [category]: list.includes(dance)
          ? list.filter((d) => d !== dance)
          : [...list, dance],
      },
    };
  });

// --- Presets ----------------------------------------------------------------

const PROGRAM_CATEGORIES: readonly Category[] = ["Standard", "Latin"];

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

const isPositiveNumber = (v: unknown): v is number =>
  typeof v === "number" && Number.isFinite(v) && v > 0;

const isNonNegativeNumber = (v: unknown): v is number =>
  typeof v === "number" && Number.isFinite(v) && v >= 0;

const isCategory = (v: unknown): v is Category =>
  PROGRAM_CATEGORIES.includes(v as Category);

const stringList = (v: unknown): string[] =>
  Array.isArray(v) ? v.filter((d): d is string => typeof d === "string") : [];

/** One saved round rebuilt with a fresh id, or null without a usable group. */
const roundFromPreset = (saved: unknown): RoundConfig | null => {
  if (!isRecord(saved)) return null;
  const groups = Array.isArray(saved.groups)
    ? saved.groups.filter(isCategory).slice(0, MAX_ROUND_GROUPS)
    : [];
  if (groups.length < MIN_ROUND_GROUPS) return null;
  const dances = isRecord(saved.dances) ? saved.dances : {};
  return normalizeRound({
    id: createRoundId(),
    type: saved.type === "Final" ? "Final" : "Round",
    groups,
    dances: {
      Standard: stringList(dances.Standard),
      Latin: stringList(dances.Latin),
    },
  });
};

/**
 * Rebuilds a live programme from a saved preset, field by field: anything
 * missing or invalid (stale storage, older shape) falls back to the default,
 * unknown dances and categories are dropped, and every round gets a fresh id
 * so the loaded programme never shares a reference with the stored one.
 */
export const configFromPreset = (saved: unknown): PerformanceConfig => {
  const defaults = createDefaultConfig();
  if (!isRecord(saved)) return defaults;
  const rounds = Array.isArray(saved.rounds)
    ? saved.rounds
        .map(roundFromPreset)
        .filter((r): r is RoundConfig => r !== null)
    : [];
  return {
    rounds: rounds.length > 0 ? rounds : defaults.rounds,
    duration: isPositiveNumber(saved.duration)
      ? saved.duration
      : defaults.duration,
    pauseDuration: isNonNegativeNumber(saved.pauseDuration)
      ? saved.pauseDuration
      : defaults.pauseDuration,
    pasoClashes:
      saved.pasoClashes === 2 || saved.pasoClashes === 3
        ? saved.pasoClashes
        : defaults.pasoClashes,
    announcements:
      typeof saved.announcements === "boolean"
        ? saved.announcements
        : defaults.announcements,
    regulationTempo:
      typeof saved.regulationTempo === "boolean"
        ? saved.regulationTempo
        : defaults.regulationTempo,
  };
};

const sameList = (a: readonly string[], b: readonly string[]) =>
  a.length === b.length && a.every((v, i) => v === b[i]);

const sameSet = (a: readonly string[], b: readonly string[]) =>
  sameList([...a].sort(), [...b].sort());

/**
 * True when two programmes are the same, round ids aside (a loaded preset
 * gets fresh ids). Groups are compared in floor order; the dances of a
 * category as a set (their order is the global dance order setting).
 */
export const isSameProgram = (
  a: PerformanceConfig,
  b: PerformanceConfig,
): boolean =>
  a.duration === b.duration &&
  a.pauseDuration === b.pauseDuration &&
  a.pasoClashes === b.pasoClashes &&
  a.announcements === b.announcements &&
  (a.regulationTempo ?? false) === (b.regulationTempo ?? false) &&
  a.rounds.length === b.rounds.length &&
  a.rounds.every((round, i) => {
    const other = b.rounds[i];
    return (
      round.type === other.type &&
      sameList(round.groups, other.groups) &&
      PROGRAM_CATEGORIES.every((c) => sameSet(round.dances[c], other.dances[c]))
    );
  });

// --- Playlist ---------------------------------------------------------------

const ORDINALS = [
  "premier",
  "deuxième",
  "troisième",
  "quatrième",
  "cinquième",
  "sixième",
  "septième",
  "huitième",
  "neuvième",
  "dixième",
];

export const ordinal = (n: number): string => ORDINALS[n - 1] ?? `${n}e`;

/** Dance duration in seconds, Paso Doble driven by the clash count. */
export const danceDuration = (
  dance: string,
  cfg: Pick<PerformanceConfig, "duration" | "pasoClashes">,
): number => {
  if (isPasoDoble(dance)) return cfg.pasoClashes === 2 ? 80 : 120;
  return cfg.duration;
};

export interface RoundCategoryProblem {
  roundIndex: number;
  category: Category;
}

export interface MissingDances extends RoundCategoryProblem {
  dances: string[];
}

export interface OffTempoDance extends RoundCategoryProblem {
  dance: string;
  /** Tracks of the dance in the library, all outside its tempo range. */
  outOfRange: number;
}

export interface ProgramValidation {
  /** Rounds (1-based) with a group whose category has no dance selected. */
  emptyRounds: RoundCategoryProblem[];
  /** Dances for which the library has no track, grouped by round. */
  missing: MissingDances[];
  /** Dances whose tracks all miss the regulation tempo. */
  offTempo: OffTempoDance[];
}

/**
 * @param tracks the playable pool (tempo-filtered in competition).
 * @param allTracks the same library before the tempo filter — tells « no
 *   music » from « no music at the right tempo ». Defaults to `tracks`.
 */
export const validateProgram = (
  cfg: PerformanceConfig,
  tracks: TrackData[],
  order: DanceOrder = OFFICIAL_DANCE_ORDER,
  allTracks: TrackData[] = tracks,
): ProgramValidation => {
  const emptyRounds: RoundCategoryProblem[] = [];
  const missing: MissingDances[] = [];
  const offTempo: OffTempoDance[] = [];
  cfg.rounds.forEach((raw, i) => {
    const round = normalizeRound(raw, order);
    for (const category of roundCategories(round)) {
      const dances = round.dances[category];
      if (dances.length === 0) {
        emptyRounds.push({ roundIndex: i + 1, category });
        continue;
      }
      const absent: string[] = [];
      for (const d of dances) {
        if (tracks.some((t) => trackMatchesDance(t.style, d))) continue;
        const outOfRange = allTracks.filter((t) =>
          trackMatchesDance(t.style, d),
        ).length;
        if (outOfRange > 0) {
          offTempo.push({ roundIndex: i + 1, category, dance: d, outOfRange });
        } else {
          absent.push(d);
        }
      }
      if (absent.length > 0) {
        missing.push({ roundIndex: i + 1, category, dances: absent });
      }
    }
  });
  return { emptyRounds, missing, offTempo };
};

const describeOffTempo = (o: OffTempoDance): string => {
  const range = tempoRange(o.dance);
  const span = range ? ` — entre ${range.min} et ${range.max} MPM` : "";
  return `• Tour ${o.roundIndex} (${CATEGORY_LABELS[o.category]}) : ${danceLabel(
    o.dance,
  )}${span} (${o.outOfRange} ${
    o.outOfRange > 1 ? "musiques hors tempo" : "musique hors tempo"
  })`;
};

/** French, user-facing description of the validation problems (or null). */
export const describeValidation = (v: ProgramValidation): string | null => {
  if (v.emptyRounds.length > 0) {
    const list = v.emptyRounds
      .map((e) => `tour ${e.roundIndex} (${CATEGORY_LABELS[e.category]})`)
      .join(", ");
    return `Sélectionnez au moins une danse pour : ${list}.`;
  }
  const blocks: string[] = [];
  if (v.missing.length > 0) {
    const lines = v.missing.map(
      (m) =>
        `• Tour ${m.roundIndex} (${CATEGORY_LABELS[m.category]}) : ${m.dances
          .map(danceLabel)
          .join(", ")}`,
    );
    blocks.push(`Aucune musique disponible pour :\n${lines.join("\n")}`);
  }
  if (v.offTempo.length > 0) {
    blocks.push(
      `Aucune musique au tempo réglementaire pour :\n${v.offTempo
        .map(describeOffTempo)
        .join(
          "\n",
        )}\nRetirez ces danses du programme ou proposez une correction de tempo depuis la bibliothèque.`,
    );
  }
  return blocks.length > 0 ? blocks.join("\n\n") : null;
};

export interface RoundStep {
  dance: string;
  category: Category;
  /** 1-based group number. */
  groupIndex: number;
  /** 0-based position of the dance in its category. */
  danceIndex: number;
}

/**
 * Floor order of a round. Dances follow the category's configured order.
 *
 * - Preliminary rounds are dance-major: for every dance position, the groups
 *   take the floor in order, each dancing its category's dance (a category
 *   with fewer dances drops out): Samba G1, Samba G2, Cha-cha-cha G1…
 * - A Final is group-major: each group dances all its dances back-to-back
 *   before the next group takes the floor: G1 Samba, Cha-cha-cha, Rumba,
 *   Paso doble, Jive, then G2… With a single group both orders are the same.
 */
export const roundSequence = (
  raw: RoundConfig,
  order: DanceOrder = OFFICIAL_DANCE_ORDER,
): RoundStep[] => {
  const round = normalizeRound(raw, order);
  const steps: RoundStep[] = [];
  const step = (g: number, d: number): RoundStep => {
    const category = round.groups[g];
    return {
      dance: round.dances[category][d],
      category,
      groupIndex: g + 1,
      danceIndex: d,
    };
  };
  if (round.type === "Final") {
    round.groups.forEach((category, g) => {
      round.dances[category].forEach((_, d) => steps.push(step(g, d)));
    });
    return steps;
  }
  const maxDances = Math.max(
    ...round.groups.map((c) => round.dances[c].length),
  );
  for (let d = 0; d < maxDances; d++) {
    round.groups.forEach((category, g) => {
      if (d < round.dances[category].length) steps.push(step(g, d));
    });
  }
  return steps;
};

/**
 * Builds the competition playlist, following each round's floor order (see
 * roundSequence). In a preliminary round, for every dance position, the groups
 * take the floor in order, each dancing its category's dance: groups Standard,
 * Latines, Standard → Valse lente, Samba, Valse lente, then Tango,
 * Cha-cha-cha, Tango… (a category with fewer dances simply drops out). In a
 * Final, each group dances all its dances in a row before the next group.
 * A track is picked per group, cycling through a shuffled pool so groups of
 * the same dance get different music whenever the library allows it.
 * `opensCategory` marks the first group of another category taking the floor
 * in a mixed round — always on its first dance, in both orders.
 * Dances follow `order` (the user's per-category order, official by default):
 * every round — finals included — and its announcements honour it.
 */
export const buildPlaylist = (
  cfg: PerformanceConfig,
  tracks: TrackData[],
  random: () => number = Math.random,
  order: DanceOrder = OFFICIAL_DANCE_ORDER,
): PlaylistItem[] => {
  const items: Omit<PlaylistItem, "announcementText">[] = [];
  const totalRounds = cfg.rounds.length;
  // Shared per-dance pools so a dance repeated in several rounds keeps
  // rotating through the library instead of replaying the same track.
  const pools = new Map<string, { list: TrackData[]; next: number }>();

  const pick = (dance: string): TrackData | null => {
    let pool = pools.get(dance);
    if (!pool) {
      const candidates = tracks.filter((t) =>
        trackMatchesDance(t.style, dance),
      );
      if (candidates.length === 0) return null;
      const list = [...candidates];
      for (let i = list.length - 1; i > 0; i--) {
        const j = Math.floor(random() * (i + 1));
        [list[i], list[j]] = [list[j], list[i]];
      }
      pool = { list, next: 0 };
      pools.set(dance, pool);
    }
    const track = pool.list[pool.next % pool.list.length];
    pool.next += 1;
    return track;
  };

  cfg.rounds.forEach((raw, r) => {
    const round = normalizeRound(raw, order);
    const mixed = roundCategories(round).length > 1;
    for (const step of roundSequence(round, order)) {
      const track = pick(step.dance);
      if (!track) continue;
      items.push({
        track,
        style: step.dance,
        duration: danceDuration(step.dance, cfg),
        isPaso: isPasoDoble(step.dance),
        groupIndex: step.groupIndex,
        totalGroups: round.groups.length,
        roundIndex: r + 1,
        totalRounds,
        roundType: round.type,
        category: step.category,
        mixed,
        danceIndex: step.danceIndex,
        dancesInRound: round.dances[step.category].length,
        opensCategory:
          mixed &&
          step.danceIndex === 0 &&
          round.groups.indexOf(step.category) === step.groupIndex - 1 &&
          step.groupIndex > 1,
      });
    }
  });

  return items.map((item) => ({
    ...item,
    announcementText: getAnnouncementText(item),
  }));
};

// --- Announcements ----------------------------------------------------------

type AnnouncementItem = Pick<
  PlaylistItem,
  | "style"
  | "groupIndex"
  | "totalGroups"
  | "roundIndex"
  | "totalRounds"
  | "roundType"
  | "danceIndex"
  | "dancesInRound"
  | "category"
  | "mixed"
  | "opensCategory"
>;

interface Articles {
  /** "la Samba" / "le Tango" */
  the: string;
  /** "de la Samba" / "du Tango" */
  of: string;
  /** "à la Samba" / "au Tango" */
  to: string;
  /** Bare name: "Samba" */
  name: string;
}

/** Spoken forms: announcements are TTS input only, never displayed. */
const articles = (dance: string): Articles => {
  const name = spokenDanceName(dance);
  const feminine = DANCE_INFO[dance]?.feminine ?? false;
  return feminine
    ? { the: `la ${name}`, of: `de la ${name}`, to: `à la ${name}`, name }
    : { the: `le ${name}`, of: `du ${name}`, to: `au ${name}`, name };
};

const capitalize = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** « Place aux latines » / « Place au standard ». */
const CATEGORY_TO: Record<Category, string> = {
  Standard: "au standard",
  Latin: "aux latines",
};
/** « Et maintenant les latines… » */
const CATEGORY_THE: Record<Category, string> = {
  Standard: "le standard",
  Latin: "les latines",
};

/**
 * Deterministic template choice: same item → same text (preload == playback).
 * `salt` lets two parts of one sentence vary independently.
 */
const choose = (
  item: AnnouncementItem,
  templates: string[],
  salt = "",
): string => {
  const key = `${item.roundIndex}|${item.style}|${item.groupIndex}|${item.danceIndex}${salt}`;
  const idx = parseInt(fnv1aHash(key), 16) % templates.length;
  return templates[idx];
};

/**
 * Closing call of an announcement, sending the couples to the floor:
 * « Deuxième groupe, en piste ! » — or, with a single group, the couples (the
 * finalists in a final) without naming any group.
 */
const floorCall = (item: AnnouncementItem): string => {
  if (item.totalGroups <= 1) {
    return choose(
      item,
      item.roundType === "Final"
        ? ["Les finalistes, en piste !", "Finalistes… à vous la piste !"]
        : [
            "Les couples, en piste !",
            "Tous les couples, en piste, s'il vous plaît !",
          ],
      "|call",
    );
  }
  const groupOrd = ordinal(item.groupIndex);
  return choose(
    item,
    [
      `${capitalize(groupOrd)} groupe, en piste !`,
      `${capitalize(groupOrd)} groupe, à vous la piste !`,
      `On attend le ${groupOrd} groupe sur la piste !`,
    ],
    "|call",
  );
};

/**
 * Natural French announcement, in the voice of a ballroom MC calling the
 * NEXT dance at the start of the preparation break (« préparez-vous… »), not
 * a "here it is" line. Punctuation and ellipses are deliberate: they give the
 * neural TTS voice its breathing and its rising intonation. The group is only
 * named when the round has several. In a Final (group-major order, see
 * roundSequence) a group is announced when it takes the floor on its first
 * dance; its next dances are announced as dance changes.
 */
export const getAnnouncementText = (item: AnnouncementItem): string => {
  const a = articles(item.style);
  const isFinal = item.roundType === "Final";
  const call = floorCall(item);
  const groupOrd = ordinal(item.groupIndex);
  const firstOfRound = item.danceIndex === 0 && item.groupIndex === 1;
  const lastDance =
    item.danceIndex === item.dancesInRound - 1 && item.dancesInRound > 1;

  if (firstOfRound) {
    if (isFinal) {
      return choose(item, [
        `Mesdames et messieurs… voici la finale ! Nous commençons avec ${a.the}. ${call}`,
        `Place à la grande finale ! Préparez-vous pour ${a.the}… ${call}`,
        `Et voici le moment tant attendu… la finale ! On ouvre avec ${a.the}. ${call}`,
      ]);
    }
    const roundOrd = ordinal(item.roundIndex);
    return choose(item, [
      `Mesdames et messieurs, bienvenue pour le ${roundOrd} tour ! Préparez-vous pour ${a.the}… ${call}`,
      `Le ${roundOrd} tour va commencer… et on ouvre avec ${a.the} ! ${call}`,
      `C'est parti pour le ${roundOrd} tour ! Première danse… ${a.the}. ${call}`,
    ]);
  }

  if (item.opensCategory) {
    // Mixed round: the first group of the other category takes the floor.
    return choose(item, [
      `Et maintenant, place ${CATEGORY_TO[item.category]}… on commence avec ${a.the} ! ${call}`,
      `On change d'ambiance… voici ${CATEGORY_THE[item.category]}, avec ${a.the} ! ${call}`,
    ]);
  }

  const lastGroup =
    item.groupIndex === item.totalGroups && item.totalGroups > 2;

  if (isFinal) {
    // Group-major: a new group takes the floor on its first dance, then the
    // announcements only follow the dance changes within that group.
    if (item.danceIndex === 0) {
      return lastGroup
        ? choose(item, [
            `Et maintenant, le dernier groupe de la finale ! On commence avec ${a.the}… en piste !`,
            `Place au ${groupOrd} et dernier groupe ! Préparez-vous pour ${a.the}… à vous la piste !`,
          ])
        : choose(item, [
            `Au tour du ${groupOrd} groupe de la finale ! On ouvre avec ${a.the}… en piste !`,
            `Place au ${groupOrd} groupe ! Préparez-vous pour ${a.the}… à vous la piste !`,
          ]);
    }
    if (lastDance) {
      // « Pour terminer » only rings true for the very last group.
      const end = item.totalGroups <= 1 || item.groupIndex === item.totalGroups;
      return choose(
        item,
        end
          ? [
              `Et voici la dernière danse de cette finale… ${a.the} ! ${call}`,
              `Pour terminer en beauté… ${a.the} ! ${call}`,
            ]
          : [
              `Dernière danse pour ce groupe… préparez-vous pour ${a.the} ! ${call}`,
              `Et pour finir ce passage en beauté… ${a.the} ! ${call}`,
            ],
      );
    }
    return choose(item, [
      `On enchaîne avec ${a.the}… ${call}`,
      `Préparez-vous pour ${a.the} ! ${call}`,
      `Danse suivante… ${a.the} ! ${call}`,
    ]);
  }

  if (item.groupIndex > 1) {
    // In a mixed round the previous group danced another category: no
    // « toujours / encore » wording then.
    if (item.mixed) {
      return lastGroup
        ? choose(item, [
            `Et pour finir… ${a.the}, avec le ${groupOrd} et dernier groupe !`,
            `${capitalize(a.the)}… ${groupOrd} et dernier groupe, en piste !`,
          ])
        : choose(item, [
            `Au tour du ${groupOrd} groupe… avec ${a.the} !`,
            `${capitalize(a.the)}… ${groupOrd} groupe, en piste !`,
          ]);
    }
    if (lastGroup) {
      return choose(item, [
        `Toujours ${a.the}… ${groupOrd} et dernier groupe, en piste !`,
        `Et pour terminer ${a.the}… le dernier groupe, à vous !`,
      ]);
    }
    return choose(item, [
      `Toujours ${a.the}… ${groupOrd} groupe, préparez-vous !`,
      `On reste sur ${a.the}… au tour du ${groupOrd} groupe !`,
      `${capitalize(a.the)}, encore une fois… ${groupOrd} groupe, en piste !`,
    ]);
  }

  // First group of a dance that is not the first of the round.
  if (lastDance) {
    return choose(item, [
      `Dernière danse de ce tour… préparez-vous pour ${a.the} ! ${call}`,
      `Et pour finir ce tour en beauté… ${a.the} ! ${call}`,
    ]);
  }
  return choose(item, [
    `On enchaîne avec ${a.the}… ${call}`,
    `Préparez-vous pour ${a.the} ! ${call}`,
    `Danse suivante… ${a.the} ! ${call}`,
    `Et maintenant, place ${a.to}… ${call}`,
  ]);
};

export const CLOSING_ANNOUNCEMENT =
  "Merci à tous, c'est terminé ! Bravo aux danseurs.";

/** Group label: « Groupe 2/3 », or « Groupe unique ». */
export const describeGroup = (
  item: Pick<PlaylistItem, "groupIndex" | "totalGroups">,
): string =>
  item.totalGroups <= 1
    ? "Groupe unique"
    : `Groupe ${item.groupIndex}/${item.totalGroups}`;

/** Short French context line for the player screen. */
export const describeItem = (item: PlaylistItem): string => {
  const parts = [
    `Tour ${item.roundIndex}`,
    CATEGORY_LABELS[item.category],
    danceLabel(item.style),
    ...(item.roundType === "Final" ? ["Finale"] : []),
    ...(item.roundType === "Final" && item.totalGroups <= 1
      ? []
      : [describeGroup(item)]),
  ];
  return parts.join(" · ");
};
