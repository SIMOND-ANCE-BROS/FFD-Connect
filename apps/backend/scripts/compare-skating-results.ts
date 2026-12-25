#!/usr/bin/env tsx
/**
 * Double calculation of the Skating System engine (#650): computes published
 * finals again from the judges' marks and compares places and totals.
 *
 * Usage: tsx scripts/compare-skating-results.ts <folder>
 * The folder holds « ergwert.htm » pages of TopTurnier exports, at any depth
 * and under any name. Nothing is sent or stored, no name is read or printed.
 * Runbook: docs/exploitation/skating-double-calcul.md
 */

import { readdirSync, readFileSync } from "fs";
import { join } from "path";
import { decodePage } from "../src/competitions/results-import/topturnier/topturnier-html";
import {
  compareFinal,
  readPublishedFinal,
} from "./compare-skating-results.utils";

const folder = process.argv[2];
if (!folder) {
  console.error("Usage: tsx scripts/compare-skating-results.ts <folder>");
  process.exit(1);
}

let finals = 0;
let couples = 0;
let withoutFinal = 0;
const failures: string[] = [];
const rules = new Map<number, number>();

const pages = readdirSync(folder, { recursive: true, encoding: "utf8" })
  .filter((file) => /\.html?$/i.test(file))
  .sort();
for (const page of pages) {
  const rows = readPublishedFinal(decodePage(readFileSync(join(folder, page))));
  if (rows.length === 0) {
    withoutFinal++;
    continue;
  }
  const comparison = compareFinal(rows);
  if (comparison.status === "same") {
    finals++;
    couples += comparison.couples;
    for (const rule of comparison.rules) {
      rules.set(rule, (rules.get(rule) ?? 0) + 1);
    }
  } else {
    const why =
      comparison.status === "different"
        ? comparison.differences.join(" ; ")
        : comparison.reason;
    failures.push(`${page} : ${why}`);
  }
}

console.warn(`Finales sans écart : ${finals} (${couples} couples ou solos)`);
console.warn(`Pages sans finale : ${withoutFinal}`);
for (const [rule, count] of [...rules].sort(([a], [b]) => a - b)) {
  console.warn(`Règle ${rule} : ${count} finales`);
}
console.warn(`Finales en écart ou illisibles : ${failures.length}`);
for (const failure of failures) console.error(`  ${failure}`);
process.exit(failures.length > 0 || finals === 0 ? 1 : 0);
