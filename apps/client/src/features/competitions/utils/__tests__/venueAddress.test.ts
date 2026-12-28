import { formatVenueAddress } from "../venueAddress";

describe("formatVenueAddress (#1480)", () => {
  it.each([
    [
      {
        address: "24 boulevard Gambetta 76000 ROUEN",
        zipCode: "76000",
        city: "ROUEN",
      },
      "24 boulevard Gambetta 76000 ROUEN",
    ],
    [
      { address: "avenue de Marseille", zipCode: "13127", city: "Marseille" },
      "avenue de Marseille, 13127 Marseille",
    ],
    [{ address: "1 rue du Bal", location: "Lyon" }, "1 rue du Bal, Lyon"],
    [{ zipCode: "69003", city: "Lyon", location: "x" }, "69003 Lyon"],
    [{ address: null, city: null, location: "Lyon" }, "Lyon"],
  ])("writes %p once", (venue, expected) => {
    expect(formatVenueAddress(venue)).toBe(expected);
  });
});
