import {
  currentSeason,
  formatPrice,
  parsePrice,
  paymentMethodLabel,
  priceToInput,
  seasonLabel,
  toOfflineMethod,
} from "../clubMembership";

describe("club membership helpers (#647)", () => {
  it.each([
    ["2027-08-31T21:59:59Z", 2026],
    ["2027-08-31T22:00:00Z", 2027], // September 1 in Paris
    ["2028-01-10T12:00:00Z", 2027],
  ])("%s is in season %i", (instant, season) => {
    expect(currentSeason(new Date(instant))).toBe(season);
  });

  it.each([
    ["250", 25000],
    ["250,5", 25050],
    [" 1 250.05 € ", 125005],
    ["0", 0],
    ["10000", 1_000_000],
    ["10000,01", null],
    ["-5", null],
    ["12,345", null],
    ["gratuit", null],
    ["", null],
  ])("reads the price « %s »", (text, cents) => {
    expect(parsePrice(text)).toBe(cents);
  });

  it("writes prices, seasons and payment methods", () => {
    expect(priceToInput(25000)).toBe("250");
    expect(priceToInput(25050)).toBe("250,50");
    expect(formatPrice(0)).toBe("Gratuit");
    expect(formatPrice(25050)).toMatch(/^250,50\s€$/);
    expect(seasonLabel(2026)).toBe("2026-2027");
    expect(paymentMethodLabel("CHECK")).toBe("Chèque");
    expect(paymentMethodLabel("ONLINE")).toBe("Paiement en ligne");
    expect(toOfflineMethod("ONLINE")).toBeNull();
    expect(toOfflineMethod("CASH")).toBe("CASH");
  });
});
