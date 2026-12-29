import {
  assertAcceptableText,
  assertNoContactDetails,
} from "./partner-search-text";

describe("partner search text filter", () => {
  it.each(["Quel connard", "ENCULÉ", "espèce de salope!", "nique ta mère"])(
    "refuses « %s »",
    (text) => {
      expect(() => assertAcceptableText(text)).toThrow();
    },
  );

  it.each([
    "Je suis crevé après l'entraînement",
    "On travaille un pas de deux (PD) samedi ?",
    "Réputé pour son paso doble",
    "Elle habite à Toulouse",
    "Un petit cha-cha ?",
    null,
    undefined,
    "",
  ])("lets « %s » through", (text) => {
    expect(() => assertAcceptableText(text)).not.toThrow();
  });

  it.each([
    "Appelez-moi au 06 12 34 56 78",
    "+33612345678",
    "ecrire a danse@example.org",
    "https://example.org",
    "www.example.org",
  ])("keeps contact details out of a profile: « %s »", (text) => {
    expect(() => assertNoContactDetails(text)).toThrow();
  });

  it.each(["Trois entraînements par semaine", "Vu au 2026-2027", "1,68 m"])(
    "accepts « %s » in a profile",
    (text) => {
      expect(() => assertNoContactDetails(text)).not.toThrow();
    },
  );
});
