/**
 * Scenario « réveil sous charge » (issue #488): several phones open the app
 * while the backend sleeps (scale-to-zero). Each one sends the app's silent
 * pre-warm, GET /health, once, and waits for the answer.
 *
 *   k6 run apps/backend/test/load/wake.js
 *
 * Knobs: PHONES (default 40, under the 100 requests/min per IP).
 */
import http from "k6/http";
import { check } from "k6";
import { BASE_URL, baseHeaders } from "./lib/config.js";

const PHONES = Number(__ENV.PHONES || "40");

export const options = {
  scenarios: {
    wake: {
      executor: "per-vu-iterations",
      vus: PHONES,
      iterations: 1,
      maxDuration: "4m",
    },
  },
  thresholds: { checks: ["rate>0.99"] },
};

export default function () {
  const res = http.get(`${BASE_URL}/health`, {
    headers: baseHeaders(),
    timeout: "180s",
    tags: { name: "GET /health (wake)" },
  });
  check(res, { "health 200": (r) => r.status === 200 });
}
