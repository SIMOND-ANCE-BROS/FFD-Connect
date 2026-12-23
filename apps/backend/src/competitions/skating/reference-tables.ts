/**
 * Worked examples published with the rules, back numbers only.
 *
 * OFFICIAL: "WDSF-Skating System", edition I/2001, Austrian dancesport
 * federation (tables 1 to 17):
 * https://a2024.tanzsportverband.at/file/1333/9skating.pdf
 * GUIDE: "The Skating System", scrutineering guide, same site (rules 5 to 11
 * and the closing "Example"):
 * https://a2024.tanzsportverband.at/file-download/3800/the_skating_system.pdf
 */

/** One line per couple: number, marks of judges A, B, C…, expected place. */
export interface DanceTable {
  name: string;
  rows: [couple: number, marks: string, place: number][];
}

export const DANCE_TABLES: DanceTable[] = [
  {
    name: "OFFICIAL table 1 (rule 5)",
    rows: [
      [1, "15112", 1],
      [2, "22541", 2],
      [3, "33323", 3],
      [4, "44234", 4],
      [5, "51455", 5],
      [6, "66666", 6],
    ],
  },
  {
    name: "OFFICIAL table 2 (rule 6)",
    rows: [
      [1, "11144", 1],
      [2, "32211", 2],
      [3, "25522", 3],
      [4, "43453", 4],
      [5, "54335", 5],
      [6, "66666", 6],
    ],
  },
  {
    name: "OFFICIAL table 3 (rule 7a)",
    rows: [
      [1, "11155", 1],
      [2, "22514", 2],
      [3, "55222", 3],
      [4, "33461", 4],
      [5, "44333", 5],
      [6, "66646", 6],
    ],
  },
  {
    name: "OFFICIAL table 4 (rule 7b)",
    rows: [
      [1, "21511", 1],
      [2, "12255", 2],
      [3, "56122", 3],
      [4, "33336", 4],
      [5, "44464", 5],
      [6, "65643", 6],
    ],
  },
  {
    name: "OFFICIAL table 5 (rule 8)",
    rows: [
      [1, "11323", 1],
      [2, "65411", 2],
      [3, "24155", 3],
      [4, "42562", 4],
      [5, "56234", 5],
      [6, "33646", 6],
    ],
  },
  {
    name: "GUIDE rule 5",
    rows: [
      [51, "11121", 1],
      [52, "42212", 2],
      [53, "33354", 3],
      [54, "24543", 4],
      [55, "56435", 5],
      [56, "65666", 6],
    ],
  },
  {
    name: "GUIDE rule 6",
    rows: [
      [61, "1121421", 1],
      [62, "6215212", 2],
      [63, "2433633", 3],
      [64, "3352154", 4],
      [65, "4564365", 5],
      [66, "5646546", 6],
    ],
  },
  {
    name: "GUIDE rule 7",
    rows: [
      [71, "3161121", 1],
      [72, "2215313", 2],
      [73, "1542262", 3],
      [74, "5424654", 4],
      [75, "4633546", 5],
      [76, "6356435", 6],
    ],
  },
  {
    name: "GUIDE rule 8",
    rows: [
      [81, "3332523", 1],
      [82, "4443232", 2],
      [83, "2266414", 3],
      [84, "1615146", 4],
      [85, "5551361", 5],
      [86, "6124655", 6],
    ],
  },
];

/** Number, place in each dance, expected final place. */
export interface SummaryTable {
  name: string;
  rows: [couple: number, dances: number[], place: number][];
}

/** Final summaries settled by rules 9 and 10 alone. */
export const SUMMARY_TABLES: SummaryTable[] = [
  {
    name: "OFFICIAL table 6 (rule 9)",
    rows: [
      [1, [1, 2, 2, 2], 1],
      [2, [3, 1, 1, 4], 2],
      [3, [2, 3, 3, 3], 3],
      [4, [4, 4, 4, 1], 4],
      [5, [5, 5, 5, 6], 5],
      [6, [6, 6, 6, 5], 6],
    ],
  },
  {
    name: "OFFICIAL table 7 (rules 10a and 10d)",
    rows: [
      [1, [1, 1, 2, 5], 1],
      [2, [3, 3, 1, 2], 2],
      [3, [2, 5, 4, 4], 4],
      [4, [4, 2, 3, 6], 3],
      [5, [6, 6, 5, 1], 6],
      [6, [5, 4, 6, 3], 5],
    ],
  },
  {
    name: "OFFICIAL table 8 (rule 10b, first sentence)",
    rows: [
      [1, [3, 1, 1, 1], 1],
      [2, [1, 2, 2, 6], 2],
      [3, [2, 3, 3, 3], 3],
      [4, [4, 4, 4, 5], 4],
      [5, [5, 5, 5, 2], 5],
      [6, [6, 6, 6, 4], 6],
    ],
  },
  {
    name: "OFFICIAL table 9 (rule 10b, second sentence)",
    rows: [
      [1, [2, 1, 1, 1], 1],
      [2, [1, 2, 3, 4], 2],
      [3, [3, 3, 2, 2], 3],
      [4, [4, 4, 5, 5], 5],
      [5, [6, 5, 4, 3], 4],
      [6, [5, 6, 6, 6], 6],
    ],
  },
  {
    name: "OFFICIAL table 10 (rule 10c)",
    rows: [
      [1, [2, 2, 2, 4], 1],
      [2, [1, 1, 6, 5], 2],
      [3, [6, 3, 1, 3], 3],
      [4, [4, 4, 4, 1], 4],
      [5, [3, 5, 3, 2], 5],
      [6, [5, 6, 5, 6], 6],
    ],
  },
  {
    name: "GUIDE rule 10, two couples",
    rows: [
      [101, [1, 1, 3], 1],
      [102, [2, 2, 1], 2],
      [103, [6, 4, 2], 3],
      [104, [5, 3, 4], 4],
      [105, [4, 5, 5], 5],
      [106, [3, 6, 6], 6],
    ],
  },
  {
    name: "GUIDE rule 10, four couples",
    rows: [
      [101, [1, 6, 4, 1], 1],
      [102, [6, 2, 2, 2], 2],
      [103, [2, 1, 6, 3], 3],
      [104, [3, 4, 1, 4], 4],
      [105, [5, 3, 5, 5], 5],
      [106, [4, 5, 3, 6], 6],
    ],
  },
];

/** Final summaries where rule 10 leaves `tied` couples equal at `place`. */
export const RULE_10_TIES: {
  name: string;
  rows: [couple: number, dances: number[]][];
  ties: { place: number; couples: number[] }[];
}[] = [
  {
    name: "OFFICIAL table 11 (rule 10e, 1)",
    rows: [
      [2, [1, 1, 3, 5]],
      [3, [4, 4, 1, 1]],
      [4, [2, 5, 2, 2]],
      [5, [3, 6, 4, 3]],
      [6, [5, 2, 6, 4]],
      [7, [6, 3, 5, 6]],
    ],
    ties: [{ place: 1, couples: [2, 3] }],
  },
  {
    name: "OFFICIAL table 12 (rule 10e, 2)",
    rows: [
      [2, [3, 5, 2, 2]],
      [3, [2, 2, 4, 4]],
      [4, [1, 6, 3, 3]],
      [5, [4, 4, 5, 1]],
      [6, [5, 3, 1, 6]],
      [7, [6, 1, 6, 5]],
    ],
    ties: [{ place: 1, couples: [2, 3] }],
  },
  {
    name: "OFFICIAL table 13 (rule 10e, 3)",
    rows: [
      [2, [4, 1, 6, 1]],
      [3, [2, 2, 4, 5]],
      [4, [3, 6, 2, 2]],
      [5, [5, 5, 1, 3]],
      [6, [6, 3, 3, 4]],
      [7, [1, 4, 5, 6]],
    ],
    ties: [
      { place: 2, couples: [3, 4] },
      { place: 5, couples: [6, 7] },
    ],
  },
  {
    name: "OFFICIAL table 14 (rule 10e, 4), with a shared place",
    rows: [
      [2, [1, 1, 1, 1]],
      [3, [3, 4, 5, 3]],
      [4, [4, 3, 4, 4]],
      [5, [6, 2, 6, 2]],
      [6, [2, 6, 3, 5.5]],
      [7, [5, 5, 2, 5.5]],
    ],
    ties: [{ place: 2, couples: [3, 4] }],
  },
];

/** Whole finals: marks in each dance, place in each dance, final place. */
export interface FinalTable {
  name: string;
  dances: string[];
  rows: [couple: number, marks: string[], places: number[], place: number][];
}

export const FINAL_TABLES: FinalTable[] = [
  {
    name: "OFFICIAL table 15 (rules 11a and 11c)",
    dances: ["English waltz", "Tango", "Foxtrot", "Quickstep"],
    rows: [
      [2, ["11253", "12234", "22515", "26261"], [1, 1, 2, 2], 2],
      [3, ["22525", "53122", "11252", "15152"], [2, 2, 1, 1], 1],
      [4, ["45311", "31313", "56323", "32424"], [3, 3, 4, 4], 3],
      [5, ["33636", "44441", "33136", "51513"], [4, 4, 3, 3], 4],
      [6, ["66144", "25555", "64664", "44636"], [5, 5, 6, 6], 6],
      [7, ["54462", "66666", "45441", "63345"], [6, 6, 5, 5], 5],
    ],
  },
  {
    name: "OFFICIAL table 16 (rule 11b)",
    dances: ["English waltz", "Tango", "Foxtrot", "Quickstep"],
    rows: [
      [2, ["11253", "12234", "11252", "15152"], [1, 1, 1, 1], 1],
      [3, ["22525", "53122", "56323", "32424"], [2, 2, 4, 4], 2],
      [4, ["33636", "44441", "22515", "26261"], [4, 4, 2, 2], 3],
      [5, ["45311", "31313", "33136", "51513"], [3, 3, 3, 3], 4],
      [6, ["66144", "25555", "45441", "63345"], [5, 5, 5, 5], 5],
      [7, ["54462", "66666", "64664", "44636"], [6, 6, 6, 6], 6],
    ],
  },
  {
    name: "OFFICIAL table 17 (rule 11d)",
    dances: ["English waltz", "Tango", "Foxtrot", "Quickstep"],
    rows: [
      [2, ["22525", "12234", "33136", "26261"], [2, 1, 3, 2], 1],
      [3, ["33636", "31313", "11252", "44636"], [4, 3, 1, 6], 2],
      [4, ["45311", "25555", "45441", "15152"], [3, 5, 5, 1], 3],
      [5, ["11253", "44441", "56323", "63345"], [1, 4, 4, 5], 4],
      [6, ["66144", "66666", "22515", "51513"], [5, 6, 2, 3], 5],
      [7, ["54462", "53122", "64664", "32424"], [6, 2, 6, 4], 6],
    ],
  },
  {
    name: "GUIDE rule 11",
    dances: ["Waltz", "Quickstep"],
    rows: [
      [111, ["1111111", "1111121"], [1, 1], 1],
      [112, ["5354333", "5334443"], [3, 4], 4],
      [113, ["4545545", "4555555"], [5, 5], 5],
      [114, ["3433454", "3443334"], [4, 3], 3],
      [115, ["2222222", "2222212"], [2, 2], 2],
    ],
  },
  {
    name: "GUIDE closing example, eight couples",
    dances: ["Foxtrot", "Tango"],
    rows: [
      [111, ["25664", "36554"], [4, 5], 4],
      [112, ["68157", "78387"], [6, 8], 6],
      [113, ["83288", "85468"], [8, 6], 7],
      [114, ["74332", "63133"], [3, 3], 3],
      [115, ["11526", "11245"], [2, 1], 1],
      [116, ["42411", "52622"], [1, 2], 2],
      [117, ["57873", "27771"], [7, 7], 8],
      [118, ["36745", "44816"], [5, 4], 5],
    ],
  },
];
