import {
  computeFinal,
  type DanceMarks,
  InvalidMarksError,
} from "../src/competitions/skating/final";
import type { Placing } from "../src/competitions/skating/majority";
import {
  htmlTokens,
  TextCollector,
} from "../src/competitions/results-import/topturnier/topturnier-html";

/** A couple of a published final. It has no name on purpose: a row number. */
export interface PublishedRow {
  /** First and last places shared; the same number without a tie. */
  place: [first: number, last: number];
  /** Marks of each judge, one per dance. */
  judges: number[][];
  /** Published total of the places of every dance. */
  total: number;
}

export type Comparison =
  | { status: "same"; couples: number; rules: number[] }
  | { status: "different"; differences: string[] }
  | { status: "unreadable"; reason: string };

/** Lines of every cell of every row of the page's tables. */
function tableRows(html: string): string[][][] {
  const rows: string[][][] = [];
  let line: TextCollector | null = null;
  // The judges' names sit in tooltips inside the cells: never read.
  const endLine = () => {
    if (line) rows.at(-1)?.at(-1)?.push(line.text());
    line = null;
  };
  for (const token of htmlTokens(html)) {
    if (token.kind === "text") {
      line?.add(token.text);
    } else if (token.name === "tr") {
      endLine();
      if (!token.closing) rows.push([]);
    } else if (token.name === "td") {
      endLine();
      if (!token.closing && rows.length > 0) {
        rows.at(-1)?.push([]);
        line = new TextCollector();
      }
    } else if (token.name === "br" && line) {
      endLine();
      line = new TextCollector();
    }
  }
  return rows;
}

/**
 * Final of a TopTurnier « ergwert.htm » page: one row per couple with its
 * place, its name, the rounds it danced (« F » then one line per further
 * dance), the marks of each judge and its total.
 */
export function readPublishedFinal(html: string): PublishedRow[] {
  const final: PublishedRow[] = [];
  for (const cells of tableRows(html)) {
    const place = /^(\d+)\.(?:\s*-\s*(\d+)\.)?$/.exec(cells[0]?.[0] ?? "");
    if (!place || cells.length < 5 || cells[2][0] !== "F") continue;
    const rounds = cells[2].slice(1);
    const nextRound = rounds.findIndex((round) => /^\d/.test(round));
    const dances = 1 + (nextRound < 0 ? rounds.length : nextRound);
    final.push({
      place: [Number(place[1]), Number(place.at(2) ?? place[1])],
      judges: cells
        .slice(3, -1)
        .map((marks) => marks.slice(0, dances).map(Number)),
      total: Number((cells.at(-1)?.[0] ?? "").replace(",", ".")),
    });
  }
  return final;
}

const placeText = (first: number, last: number) =>
  first === last ? `${first}` : `${first}-${last}`;

const byCouple = (placings: Placing[]) =>
  new Map(placings.map((placing) => [placing.couple, placing]));

/** Computes a published final again and lists every difference. */
export function compareFinal(rows: readonly PublishedRow[]): Comparison {
  const dances: DanceMarks[] = (rows.at(0)?.judges.at(0) ?? []).map(
    (_, dance) => ({
      dance: `Danse ${dance + 1}`,
      marks: new Map(
        // Last couple first, so that the published order cannot help.
        rows
          .map((row, i): [number, number[]] => [
            i + 1,
            row.judges.map((marks) => marks[dance]),
          ])
          .reverse(),
      ),
    }),
  );
  let result;
  try {
    result = computeFinal(dances);
  } catch (error) {
    if (!(error instanceof InvalidMarksError)) throw error;
    return { status: "unreadable", reason: error.message };
  }

  const finalPlaces = byCouple(result.placings);
  const dancePlaces = result.dances.map(({ placings }) => byCouple(placings));
  const rules = new Set<number>();
  const differences: string[] = [];
  rows.forEach((row, i) => {
    const computed = finalPlaces.get(i + 1);
    if (!computed) return;
    computed.rules.forEach((rule) => rules.add(rule));
    const published = placeText(...row.place);
    const place = placeText(
      computed.place,
      computed.place + computed.tiedWith.length,
    );
    if (place !== published) {
      differences.push(
        `ligne ${i + 1} : place ${published} publiée, ${place} calculée`,
      );
    }
    let total = 0;
    for (const places of dancePlaces) {
      const placing = places.get(i + 1);
      if (!placing) continue;
      placing.rules.forEach((rule) => rules.add(rule));
      total += placing.place + placing.tiedWith.length / 2;
    }
    // With a single dance the page repeats the place, not a total.
    if (dances.length > 1 && total !== row.total) {
      differences.push(
        `ligne ${i + 1} : total ${row.total} publié, ${total} calculé`,
      );
    }
  });
  return differences.length > 0
    ? { status: "different", differences }
    : {
        status: "same",
        couples: rows.length,
        rules: [...rules].sort((a, b) => a - b),
      };
}
