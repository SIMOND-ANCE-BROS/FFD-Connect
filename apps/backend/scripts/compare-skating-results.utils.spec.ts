import {
  compareFinal,
  readPublishedFinal,
} from "./compare-skating-results.utils";

/** Invented page, laid out like the « ergwert.htm » of TopTurnier. */
const cell = (lines: string[]) =>
  `<TD class="td5c" nowrap>${lines.join("<br>")}</TD>`;
const row = (
  place: string,
  rounds: string[],
  judges: string[][],
  tot: string,
) =>
  `<TR><TD class="td3c">${place}</TD><TD>Prénom Nom (12)<br><i>Club</i></TD>` +
  [rounds, ...judges, [tot, "&nbsp;"]].map(cell).join("\n") +
  "</TR>";
const page = (...rows: string[]) =>
  `<TABLE><TR><TD>Place</TD><TD>Nom</TD><TD>Rnd</TD><TD>A<span>Juge</span></TD><TD>Total</TD></TR>${rows.join("")}</TABLE>`;

const F2 = ["F", "&nbsp;"];
const twoDances = (firstTotal = "3.0", secondPlace = "2.") =>
  page(
    // The first couple also danced a round before the final.
    row(
      "1.",
      [...F2, "1"],
      [
        ["1", "1", "2"],
        ["1", "2", "2"],
        ["2", "2", "1"],
      ],
      firstTotal,
    ),
    row(
      secondPlace,
      F2,
      [
        ["2", "2"],
        ["2", "1"],
        ["1", "1"],
      ],
      "3.0",
    ),
    row("3.", ["1"], [["1"], ["0"], ["0"]], "1"),
  );

describe("double calculation of published finals (#650)", () => {
  it("reads the final only, without the earlier rounds", () => {
    expect(readPublishedFinal(twoDances())).toEqual([
      {
        place: [1, 1],
        judges: [
          [1, 1],
          [1, 2],
          [2, 2],
        ],
        total: 3,
      },
      {
        place: [2, 2],
        judges: [
          [2, 2],
          [2, 1],
          [1, 1],
        ],
        total: 3,
      },
    ]);
  });

  it("finds nothing in a page without a final", () => {
    expect(readPublishedFinal("<p>Rien</p>")).toEqual([]);
  });

  it("reports the places and totals that differ", () => {
    // Equal on every rule: the couples share places 1 and 2.
    expect(compareFinal(readPublishedFinal(twoDances("4.0")))).toEqual({
      status: "different",
      differences: [
        "ligne 1 : place 1 publiée, 1-2 calculée",
        "ligne 1 : total 4 publié, 3 calculé",
        "ligne 2 : place 2 publiée, 1-2 calculée",
      ],
    });
  });

  it("accepts a shared place and a single dance", () => {
    const shared = page(
      row("1.- 2.", ["F"], [["1"], ["2"]], "1,5"),
      row("1.- 2.", ["F"], [["2"], ["1"]], "1,5"),
      row("3.", ["F"], [["3"], ["3"]], "3"),
    );
    expect(compareFinal(readPublishedFinal(shared))).toEqual({
      status: "same",
      couples: 3,
      rules: [5, 7, 8],
    });
  });

  it("refuses marks that break the rules instead of guessing", () => {
    const broken = page(
      row("1.", ["F"], [["1"]], "1"),
      row("2.", ["F"], [["1"]], "2"),
    );
    expect(compareFinal(readPublishedFinal(broken))).toEqual({
      status: "unreadable",
      reason:
        "Danse 1, juge 1 : les places 1 à 2 doivent être données une fois chacune",
    });
  });
});
