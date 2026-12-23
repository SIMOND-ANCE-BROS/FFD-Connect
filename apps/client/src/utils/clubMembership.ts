import { PARIS_TIME_ZONE } from "./parisDay";

/** Season memberships of a club (#647): wording and amounts shown to users. */

/** Same bound as the server (`MAX_MEMBERSHIP_PRICE_CENTS`): 10 000 EUR. */
export const MAX_MEMBERSHIP_PRICE_CENTS = 1_000_000;

/** Payments handed to the club directly; online payment does not exist yet. */
export type OfflinePaymentMethod = "CASH" | "CHECK" | "TRANSFER";

export const PAYMENT_METHOD_OPTIONS: readonly {
  value: OfflinePaymentMethod;
  label: string;
}[] = [
  { value: "CASH", label: "Espèces" },
  { value: "CHECK", label: "Chèque" },
  { value: "TRANSFER", label: "Virement" },
];

export const paymentMethodLabel = (method: string): string =>
  PAYMENT_METHOD_OPTIONS.find((o) => o.value === method)?.label ??
  "Paiement en ligne";

/** Pre-selected method when editing: an online payment has no equivalent. */
export const toOfflineMethod = (
  method: string | undefined,
): OfflinePaymentMethod | null =>
  PAYMENT_METHOD_OPTIONS.find((o) => o.value === method)?.value ?? null;

/**
 * Federation season in progress, named by the year it starts in (September 1,
 * Europe/Paris). Same rule as the server's `currentSeason`.
 */
export function currentSeason(now: Date = new Date()): number {
  const [year, month] = now
    .toLocaleDateString("en-CA", { timeZone: PARIS_TIME_ZONE })
    .split("-")
    .map(Number);
  return month >= 9 ? year : year - 1;
}

export const seasonLabel = (season: number): string =>
  `${season}-${season + 1}`;

const euros = new Intl.NumberFormat("fr-FR", {
  style: "currency",
  currency: "EUR",
});

export const formatPrice = (cents: number): string =>
  cents === 0 ? "Gratuit" : euros.format(cents / 100);

/** Cents → the plan form's text field (« 250 » or « 250,50 »). */
export const priceToInput = (cents: number): string =>
  cents % 100 === 0
    ? String(cents / 100)
    : (cents / 100).toFixed(2).replace(".", ",");

/** « 250 », « 250,5 », « 250 € »… → cents ; null when it is not a price. */
export function parsePrice(text: string): number | null {
  const raw = text.replace(/[€\s]/g, "").replace(",", ".");
  if (!/^\d+(\.\d{1,2})?$/.test(raw)) return null;
  const cents = Math.round(Number(raw) * 100);
  return cents <= MAX_MEMBERSHIP_PRICE_CENTS ? cents : null;
}
