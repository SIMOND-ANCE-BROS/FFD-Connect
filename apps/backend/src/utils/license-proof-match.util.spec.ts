import {
  matchLicenseProofText,
  NO_LICENSE_PROOF_MATCH,
} from "./license-proof-match.util";

const EXPECTED = {
  licenseNumber: "FFD-2025-12345",
  firstName: "Jean-Éric",
  lastName: "De La Tour",
};
const attestation = (name: string, number: string) =>
  `Fédération Française de Danse\nAttestation de licence\nTitulaire : ${name}\nLicence n° ${number}\nValable jusqu'au 31/08/2027`;

describe("matchLicenseProofText (#987)", () => {
  it.each([
    ["DE LA TOUR Jean-Eric", "FFD-2025-12345"],
    ["Jean Éric de la Tour", "FFD 2025 12345"],
    ["Jean-Éric De La Tour", "FFD202512345"],
  ])("recognises %s / %s", (name, number) => {
    expect(matchLicenseProofText(attestation(name, number), EXPECTED)).toEqual({
      numberMatches: true,
      nameMatches: true,
    });
  });

  it.each([
    ["another first name", "DE LA TOUR Paul", true, false],
    ["the last name alone", "DE LA TOUR", true, false],
    ["a longer name containing it", "DE LA TOURNELLE Jean-Eric", true, false],
  ])("refuses %s", (_, name, numberMatches, nameMatches) => {
    expect(
      matchLicenseProofText(attestation(name, "FFD-2025-12345"), EXPECTED),
    ).toEqual({ numberMatches, nameMatches });
  });

  it.each(["FFD-2025-123456", "1FFD-2025-12345", "FFD-2025-12346", "12345"])(
    "refuses the number %s",
    (number) => {
      expect(
        matchLicenseProofText(
          attestation("Jean-Éric De La Tour", number),
          EXPECTED,
        ),
      ).toEqual({ numberMatches: false, nameMatches: true });
    },
  );

  it("never joins a number across two lines", () => {
    const text = "Licence\nFFD 2025\n12345";
    expect(matchLicenseProofText(text, EXPECTED).numberMatches).toBe(false);
  });

  it("matches nothing on a document that is not about a licence", () => {
    expect(
      matchLicenseProofText("Jean-Éric De La Tour FFD-2025-12345", EXPECTED),
    ).toEqual(NO_LICENSE_PROOF_MATCH);
    expect(matchLicenseProofText("", EXPECTED)).toEqual(NO_LICENSE_PROOF_MATCH);
  });

  it("never matches a number too short to be found by anything but chance", () => {
    expect(
      matchLicenseProofText("Licence n° 1234", {
        ...EXPECTED,
        licenseNumber: "1234",
      }).numberMatches,
    ).toBe(false);
  });

  it("never matches an account without a first name", () => {
    expect(
      matchLicenseProofText(attestation("De La Tour", "FFD-2025-12345"), {
        ...EXPECTED,
        firstName: " ",
      }).nameMatches,
    ).toBe(false);
  });
});
