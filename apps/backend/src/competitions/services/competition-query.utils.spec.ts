import {
  enrichCompetitionsForUser,
  evaluateEventEligibility,
  mapEventsWithEligibility,
  type EligibilityEventInput,
  type EligibilityProfile,
} from "./competition-query.utils";

const event = (
  overrides: Partial<EligibilityEventInput> = {},
): EligibilityEventInput => ({
  eventType: "COUPLE",
  ageGroup: "Adulte",
  category: "Latin",
  level: null,
  eventKind: null,
  ...overrides,
});

const profile = (
  overrides: Partial<EligibilityProfile> = {},
): EligibilityProfile => ({
  ageGroup: "Adulte",
  category: "Latin",
  competitionLevel: null,
  competitionLevelLatin: null,
  competitionLevelStandard: null,
  ...overrides,
});

const nationale = { competitionType: "NATIONALE" };

describe("evaluateEventEligibility", () => {
  it("requires an age class", () => {
    expect(
      evaluateEventEligibility(event(), nationale, profile({ ageGroup: null })),
    ).toEqual({ eligible: false, reason: "AGE_GROUP_REQUIRED" });
    expect(
      evaluateEventEligibility(event(), nationale, profile({ ageGroup: "  " })),
    ).toEqual({ eligible: false, reason: "AGE_GROUP_REQUIRED" });
    expect(evaluateEventEligibility(event(), nationale, null)).toEqual({
      eligible: false,
      reason: "AGE_GROUP_REQUIRED",
    });
  });

  describe("solo and couple classes (#1261)", () => {
    const at = { competitionType: "NATIONALE", date: "2026-11-14" };
    const born = (year: number) => new Date(Date.UTC(year, 5, 15));

    it("keeps couples open to a dancer whose profile holds a solo class", () => {
      const dancer = profile({
        ageGroup: "Solo Adulte",
        birthDate: born(2004),
      });
      expect(evaluateEventEligibility(event(), at, dancer).eligible).toBe(true);
      expect(
        evaluateEventEligibility(event({ ageGroup: "Senior II" }), at, dancer)
          .eligible,
      ).toBe(false);
    });

    it("opens solos to a dancer whose profile holds a couple class", () => {
      const dancer = profile({ ageGroup: "Adulte", birthDate: born(2004) });
      const solo = (ageGroup: string) =>
        evaluateEventEligibility(
          event({ eventType: "SOLO", ageGroup }),
          at,
          dancer,
        ).eligible;
      expect(solo("Solo Adulte")).toBe(true);
      expect(solo("Solo Junior 1")).toBe(false);
    });

    it("computes the class of a profile that has none", () => {
      const dancer = profile({ ageGroup: null, birthDate: born(2004) });
      expect(evaluateEventEligibility(event(), at, dancer).eligible).toBe(true);
    });

    it("keeps the class of the profile when it is the right kind", () => {
      const dancer = profile({ ageGroup: "Senior I", birthDate: born(2004) });
      expect(
        evaluateEventEligibility(event({ ageGroup: "Senior I" }), at, dancer)
          .eligible,
      ).toBe(true);
    });
  });

  it("rejects a discipline the dancer does not practise", () => {
    expect(
      evaluateEventEligibility(
        event({ category: "Standard" }),
        nationale,
        profile({ category: "Latin" }),
      ),
    ).toEqual({ eligible: false, reason: "WRONG_CATEGORY" });
  });

  it("does not block on the discipline when the profile has none", () => {
    expect(
      evaluateEventEligibility(
        event({ category: "Standard" }),
        nationale,
        profile({ category: null }),
      ).eligible,
    ).toBe(true);
  });

  it("accepts a Ten Dance dancer in a Latin épreuve (no strict equality)", () => {
    expect(
      evaluateEventEligibility(
        event({ category: "Latin" }),
        nationale,
        profile({ category: "Ten Dance" }),
      ).eligible,
    ).toBe(true);
  });

  it("accepts a discipline covered by a per-discipline level", () => {
    expect(
      evaluateEventEligibility(
        event({ category: "Standard" }),
        nationale,
        profile({ category: "Latin", competitionLevelStandard: "Débutant" }),
      ).eligible,
    ).toBe(true);
  });

  it("applies the Article 9 upward choices (Youth → Adulte)", () => {
    expect(
      evaluateEventEligibility(
        event({ ageGroup: "Adulte" }),
        nationale,
        profile({ ageGroup: "Youth" }),
      ).eligible,
    ).toBe(true);
    expect(
      evaluateEventEligibility(
        event({ ageGroup: "Junior I" }),
        nationale,
        profile({ ageGroup: "Adulte" }),
      ).eligible,
    ).toBe(false);
  });

  describe("level is read in the event discipline", () => {
    const classif = (category: string, level: string) =>
      event({ category, level, eventKind: "CLASSIFICATRICE" });
    const dancer = profile({
      category: "Ten Dance",
      competitionLevelLatin: "International",
      competitionLevelStandard: "Intermédiaire",
    });

    it("International in Latin enters the Latin International classificatrice only", () => {
      expect(
        evaluateEventEligibility(
          classif("Latin", "International"),
          nationale,
          dancer,
        ).eligible,
      ).toBe(true);
      expect(
        evaluateEventEligibility(classif("Latin", "Avancé"), nationale, dancer)
          .eligible,
      ).toBe(false);
    });

    it("Intermédiaire in Standard cannot enter a Standard Avancé classificatrice", () => {
      const result = evaluateEventEligibility(
        classif("Standard", "Avancé"),
        nationale,
        dancer,
      );
      expect(result.eligible).toBe(false);
      expect(result.reason).toContain("Intermédiaire");
    });

    it("falls back to the legacy single level", () => {
      expect(
        evaluateEventEligibility(
          classif("Latin", "Avancé"),
          nationale,
          profile({ competitionLevel: "Avancé" }),
        ).eligible,
      ).toBe(true);
    });

    it("a classificatrice needs a level in that discipline", () => {
      const result = evaluateEventEligibility(
        classif("Latin", "Débutant"),
        nationale,
        profile(),
      );
      expect(result.eligible).toBe(false);
      expect(result.reason).toContain("non renseigné");
    });
  });

  describe("Ten Dance", () => {
    const tenDance = event({
      category: "Ten Dance",
      eventKind: "MAJEURE",
      level: "International",
    });

    it("is open to a dancer with both disciplines (both levels)", () => {
      expect(
        evaluateEventEligibility(
          tenDance,
          nationale,
          profile({
            category: "Latin",
            competitionLevelLatin: "Débutant",
            competitionLevelStandard: "Débutant",
          }),
        ),
      ).toEqual({ eligible: true });
    });

    it("is open to a dancer declared Ten Dance", () => {
      expect(
        evaluateEventEligibility(
          tenDance,
          nationale,
          profile({ category: "Ten Dance" }),
        ).eligible,
      ).toBe(true);
    });

    it("is closed to a dancer with only one discipline", () => {
      expect(
        evaluateEventEligibility(
          tenDance,
          nationale,
          profile({
            category: "Latin",
            competitionLevelLatin: "International",
          }),
        ),
      ).toEqual({ eligible: false, reason: "WRONG_CATEGORY" });
    });

    it("ignores the level, even on a levelled classificatrice row", () => {
      expect(
        evaluateEventEligibility(
          event({
            category: "Ten Dance",
            eventKind: "CLASSIFICATRICE",
            level: "International",
          }),
          nationale,
          profile({ category: "Ten Dance", competitionLevelLatin: "Débutant" }),
        ).eligible,
      ).toBe(true);
    });
  });
});

// Espoir (« -21 ») is an event class for couples aged 16 to 20 on 31
// December: an Adulte born in 2000 must not see it as open (beta report).
describe("evaluateEventEligibility — Espoir age", () => {
  const espoir = event({
    ageGroup: "Espoir",
    level: "Avancé",
    eventKind: "CLASSIFICATRICE",
  });
  const in2026 = { competitionType: "NATIONALE", date: new Date("2026-10-17") };
  const advanced = { competitionLevelLatin: "Avancé" };

  it("closes Espoir to a dancer over 20 on 31 December", () => {
    expect(
      evaluateEventEligibility(
        espoir,
        in2026,
        profile({ ...advanced, birthDate: new Date("2000-05-18") }),
      ),
    ).toEqual({ eligible: false, reason: "ESPOIR_AGE" });
  });

  it("closes Espoir to a dancer under 16 on 31 December", () => {
    expect(
      evaluateEventEligibility(
        espoir,
        in2026,
        profile({
          ...advanced,
          ageGroup: "Junior II",
          birthDate: new Date("2012-01-10"),
        }),
      ).eligible,
    ).toBe(false);
  });

  it("keeps Espoir open to a dancer aged 16 to 20", () => {
    expect(
      evaluateEventEligibility(
        espoir,
        in2026,
        profile({
          ...advanced,
          ageGroup: "Youth",
          birthDate: new Date("2008-03-02"),
        }),
      ),
    ).toEqual({ eligible: true });
  });

  it("falls back to the age-class rule when the birth date is unknown", () => {
    expect(
      evaluateEventEligibility(
        espoir,
        in2026,
        profile({ ...advanced, ageGroup: "Youth", birthDate: null }),
      ),
    ).toEqual({ eligible: true });
  });
});

describe("enrichCompetitionsForUser", () => {
  const makeComp = (
    events: EligibilityEventInput[],
    registrations: unknown[] = [],
  ) => ({
    id: "1",
    competitionType: "NATIONALE",
    events: events.map((e) => ({ ...e, registrations })),
  });

  it("marks every competition eligible for an anonymous visitor", () => {
    const result = enrichCompetitionsForUser(
      [makeComp([event()]), makeComp([event({ category: "Standard" })])],
      null,
    );
    expect(result.every((c) => c.isEligible)).toBe(true);
  });

  it("is eligible when at least one event is", () => {
    const result = enrichCompetitionsForUser(
      [makeComp([event({ category: "Standard" }), event()])],
      profile(),
    );
    expect(result[0].isEligible).toBe(true);
  });

  it("is not eligible when the discipline does not match", () => {
    const result = enrichCompetitionsForUser(
      [makeComp([event()])],
      profile({ category: "Standard" }),
    );
    expect(result[0].isEligible).toBe(false);
  });

  it("follows the Article 9 upward choice instead of strict age equality", () => {
    const result = enrichCompetitionsForUser(
      [makeComp([event({ ageGroup: "Adulte" })])],
      profile({ ageGroup: "Youth" }),
    );
    expect(result[0].isEligible).toBe(true);
  });

  it("matches the detail screen for every event (same rule)", () => {
    const events = [
      event({ category: "Standard" }),
      event({ ageGroup: "Junior I" }),
      event({ eventKind: "CLASSIFICATRICE", level: "Avancé" }),
      event({ category: "Ten Dance", eventKind: "MAJEURE" }),
    ];
    const user = profile({ competitionLevelLatin: "Intermédiaire" });
    for (const e of events) {
      const [listed] = enrichCompetitionsForUser([makeComp([e])], user);
      const [detailed] = mapEventsWithEligibility([e], nationale, user);
      expect(listed.isEligible).toBe(detailed.eligibility.eligible);
    }
  });

  it("flags registrations", () => {
    expect(
      enrichCompetitionsForUser([makeComp([event()], [{ id: "r" }])], null)[0]
        .isRegistered,
    ).toBe(true);
    expect(
      enrichCompetitionsForUser([makeComp([event()], [])], null)[0]
        .isRegistered,
    ).toBe(false);
  });
});

describe("mapEventsWithEligibility", () => {
  it("adds the eligibility of each event", () => {
    const result = mapEventsWithEligibility(
      [event(), event({ category: "Standard" })],
      nationale,
      profile(),
    );
    expect(result.map((e) => e.eligibility)).toEqual([
      { eligible: true },
      { eligible: false, reason: "WRONG_CATEGORY" },
    ]);
    expect(result[0].category).toBe("Latin");
  });

  it("reports AGE_GROUP_REQUIRED without a profile", () => {
    const [result] = mapEventsWithEligibility([event()], nationale, null);
    expect(result.eligibility).toEqual({
      eligible: false,
      reason: "AGE_GROUP_REQUIRED",
    });
  });
});

describe("evaluateEventEligibility — club-entered Open (#638)", () => {
  const open = (overrides: Partial<EligibilityEventInput> = {}) =>
    event({ eventKind: "OPEN", ageGroup: "Senior II", ...overrides });
  const juvenile = profile({ ageGroup: "Juvénile I" });

  it("keeps the single age class when the Open lists none", () => {
    expect(evaluateEventEligibility(open(), nationale, juvenile).eligible).toBe(
      false,
    );
    expect(
      evaluateEventEligibility(open({ ageGroups: [] }), nationale, juvenile)
        .eligible,
    ).toBe(false);
  });

  it("admits a dancer through any of the Open's age classes", () => {
    expect(
      evaluateEventEligibility(
        open({ ageGroups: ["Senior II", "Juvénile I"] }),
        nationale,
        juvenile,
      ),
    ).toEqual({ eligible: true });
  });

  it("refuses a level the Open does not admit", () => {
    const dancer = profile({ competitionLevelLatin: "Avancé" });
    expect(
      evaluateEventEligibility(
        open({ ageGroup: "Adulte", openLevels: ["Débutant", "Intermédiaire"] }),
        nationale,
        dancer,
      ),
    ).toEqual({
      eligible: false,
      reason: "Cet open est réservé aux niveaux Débutant, Intermédiaire.",
    });
    expect(
      evaluateEventEligibility(
        open({ ageGroup: "Adulte", openLevels: ["débutant", " Avancé "] }),
        nationale,
        dancer,
      ),
    ).toEqual({ eligible: true });
  });

  it("refuses a dancer without a level when levels are restricted", () => {
    expect(
      evaluateEventEligibility(
        open({ ageGroup: "Adulte", openLevels: ["Débutant"] }),
        nationale,
        profile(),
      ),
    ).toEqual({
      eligible: false,
      reason: "Cet open est réservé aux niveaux Débutant.",
    });
  });
});
