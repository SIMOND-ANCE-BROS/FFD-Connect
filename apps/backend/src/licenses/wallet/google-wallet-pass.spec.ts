import {
  buildGoogleWalletClass,
  buildGoogleWalletObject,
} from "./google-wallet-pass";

const license = {
  id: "11111111-1111-4111-8111-111111111111",
  number: "FFD-000001",
  category: "Ten Dance",
  validUntil: new Date("2027-08-31T21:59:59.000Z"),
  firstName: "Camille",
  lastName: "Exemple",
};
const build = (change: Partial<typeof license> = {}) =>
  buildGoogleWalletObject({
    issuerId: "1234567890",
    license: { ...license, ...change },
    qrMessage: '{"v":2}',
  });

describe("Google Wallet license pass", () => {
  it("shows the license and carries the QR unchanged", () => {
    const pass = build();
    expect(pass).toMatchObject({
      id: `1234567890.ffd-connect-license-${license.id}`,
      classId: "1234567890.ffd-connect-license",
      state: "ACTIVE",
      cardTitle: { defaultValue: { language: "fr", value: "FFD Connect" } },
      header: { defaultValue: { value: "Camille Exemple" } },
      barcode: {
        type: "QR_CODE",
        value: '{"v":2}',
        alternateText: "FFD-000001",
      },
      // End of the last day in Paris, like the QR itself.
      validTimeInterval: { end: { date: "2027-08-31T22:00:00.000Z" } },
    });
    expect(
      Object.fromEntries(pass.textModulesData.map((m) => [m.id, m.body])),
    ).toMatchObject({ number: "FFD-000001", validUntil: "31/08/2027" });
  });

  it("falls back to the number without a name (Google requires a header)", () => {
    expect(build({ firstName: "", lastName: "" }).header).toEqual({
      defaultValue: { language: "fr", value: "FFD-000001" },
    });
  });

  it("only lays out fields the pass defines", () => {
    const ids = build().textModulesData.map((m) => m.id);
    const paths = JSON.stringify(buildGoogleWalletClass("1234567890")).match(
      /textModulesData\['(\w+)'\]/g,
    );
    expect(paths).toHaveLength(3);
    for (const path of paths ?? []) {
      expect(ids).toContain(path.slice("textModulesData['".length, -2));
    }
  });
});
