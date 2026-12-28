import {
  deadlineLabel,
  formatParisDate,
  formatParisShortDate,
  formatParisTime,
  getDeadlineDays,
  formatLiveDates,
  getEffectiveCompetitionStatus,
  isRegistrationOpen,
  offersRegistration,
  shouldShowParisLabel,
} from "../competitionCard";

describe("getDeadlineDays", () => {
  // now = Paris 2026-01-01 (UTC 00:00 → Paris 01:00, jour = 1er janvier)
  const now = new Date("2026-01-01T00:00:00Z");

  it("returns null without a deadline", () => {
    expect(getDeadlineDays(undefined, now)).toBeNull();
    expect(getDeadlineDays(null, now)).toBeNull();
  });

  it("returns null for an invalid date", () => {
    expect(getDeadlineDays("pas-une-date", now)).toBeNull();
  });

  it("returns 0 (dernier jour) when the deadline is today in Paris", () => {
    expect(getDeadlineDays("2026-01-01T20:00:00Z", now)).toBe(0);
  });

  it("returns the calendar-day count when within 14 days", () => {
    expect(getDeadlineDays("2026-01-10T12:00:00Z", now)).toBe(9);
  });

  it("returns 14 exactly at the boundary", () => {
    expect(getDeadlineDays("2026-01-15T12:00:00Z", now)).toBe(14);
  });

  it("returns null beyond 14 days", () => {
    expect(getDeadlineDays("2026-01-16T12:00:00Z", now)).toBeNull();
  });

  it("returns null when the deadline day is already past", () => {
    expect(getDeadlineDays("2025-12-31T12:00:00Z", now)).toBeNull();
  });
});

describe("deadlineLabel", () => {
  it("shows 'dernier jour' for 0", () => {
    expect(deadlineLabel(0)).toBe("Inscriptions : dernier jour !");
  });
  it("shows J-X otherwise", () => {
    expect(deadlineLabel(5)).toBe("Inscriptions : J-5");
  });
});

describe("shouldShowParisLabel", () => {
  it("is false when the device is in Paris", () => {
    expect(shouldShowParisLabel("Europe/Paris")).toBe(false);
  });
  it("is true when the device is elsewhere", () => {
    expect(shouldShowParisLabel("America/New_York")).toBe(true);
  });
});

describe("getEffectiveCompetitionStatus", () => {
  const now = new Date("2026-07-17T09:00:00Z"); // aujourd'hui

  it("reclasse un UPCOMING périmé (date passée) en PAST", () => {
    // Le cœur du bug : status stocké UPCOMING mais date dans le passé.
    expect(
      getEffectiveCompetitionStatus(
        { status: "UPCOMING", date: "2026-07-09T10:00:00Z" },
        now,
      ),
    ).toBe("PAST");
  });

  it("garde UPCOMING pour une date future", () => {
    expect(
      getEffectiveCompetitionStatus(
        { status: "UPCOMING", date: "2026-08-01T10:00:00Z" },
        now,
      ),
    ).toBe("UPCOMING");
  });

  it("traite une compétition d'aujourd'hui comme LIVE (pas PAST)", () => {
    expect(
      getEffectiveCompetitionStatus(
        { status: "UPCOMING", date: "2026-07-17T20:00:00Z" },
        now,
      ),
    ).toBe("LIVE");
  });

  it("reclasse un PAST stocké mais daté dans le futur en UPCOMING", () => {
    expect(
      getEffectiveCompetitionStatus(
        { status: "PAST", date: "2026-08-01T10:00:00Z" },
        now,
      ),
    ).toBe("UPCOMING");
  });

  it("conserve LIVE quelle que soit la date (signal backend fiable)", () => {
    expect(
      getEffectiveCompetitionStatus(
        { status: "LIVE", date: "2026-07-09T10:00:00Z" },
        now,
      ),
    ).toBe("LIVE");
    expect(
      getEffectiveCompetitionStatus(
        { status: "LIVE", date: "2026-08-01T10:00:00Z" },
        now,
      ),
    ).toBe("LIVE");
  });

  describe("two-day competition (#1471)", () => {
    // Saturday 18 and Sunday 19 July, Paris.
    const dates = {
      date: "2026-07-17T22:00:00Z",
      endDate: "2026-07-18T22:00:00Z",
    };

    it.each([
      ["the day before", "2026-07-17T21:59:00Z", "UPCOMING"],
      ["the first day", "2026-07-17T22:00:00Z", "LIVE"],
      ["the second day", "2026-07-19T12:00:00Z", "LIVE"],
      ["the day after", "2026-07-19T22:00:00Z", "PAST"],
    ])("%s", (_label, at, expected) => {
      expect(
        getEffectiveCompetitionStatus(
          { status: "UPCOMING", ...dates },
          new Date(at),
        ),
      ).toBe(expected);
    });

    it("is never LIVE once cancelled", () => {
      expect(
        getEffectiveCompetitionStatus(
          { status: "CANCELLED", ...dates },
          new Date("2026-07-19T12:00:00Z"),
        ),
      ).toBe("PAST");
      expect(
        getEffectiveCompetitionStatus(
          { status: "CANCELLED", ...dates },
          new Date("2026-07-18T12:00:00Z"),
        ),
      ).toBe("UPCOMING");
    });

    it.each([
      ["the first day", "2026-07-18T12:00:00Z", true],
      ["the second day", "2026-07-19T12:00:00Z", false],
    ])("offers registrations on %s: %s", (_label, at, expected) => {
      jest.useFakeTimers({ now: new Date(at) });
      try {
        expect(offersRegistration({ status: "UPCOMING", ...dates })).toBe(
          expected,
        );
        expect(offersRegistration({ status: "LIVE", ...dates })).toBe(false);
      } finally {
        jest.useRealTimers();
      }
    });

    it("shows the dates, and the opening time only when there is one", () => {
      const firstDay = new Date("2026-07-18T12:00:00Z");
      expect(formatLiveDates(dates.date, dates.endDate, firstDay)).toBe(
        "Du 18 au 19 juillet 2026",
      );
      expect(formatLiveDates("2026-07-18T00:00:00.000Z", null, firstDay)).toBe(
        "18 juillet 2026",
      );
      expect(formatLiveDates("2026-07-18T07:00:00Z", null, firstDay)).toBe(
        "18 juillet 2026, 09:00",
      );
    });
  });

  it("retombe sur le statut stocké si la date est absente ou invalide", () => {
    expect(
      getEffectiveCompetitionStatus({ status: "UPCOMING", date: null }, now),
    ).toBe("UPCOMING");
    expect(
      getEffectiveCompetitionStatus(
        { status: "UPCOMING", date: "pas-une-date" },
        now,
      ),
    ).toBe("UPCOMING");
  });
});

describe("isRegistrationOpen", () => {
  const now = new Date("2026-06-01T12:00:00Z");

  it.each([
    ["no deadline", null, true],
    ["unreadable deadline", "pas-une-date", true],
    ["exactly at the deadline", "2026-06-01T12:00:00Z", true],
    ["just after the deadline", "2026-06-01T11:59:59Z", false],
  ])("%s → %s", (_label, deadline, expected) => {
    expect(isRegistrationOpen(deadline, now)).toBe(expected);
  });
});

describe("formatParisTime / formatParisDate (always Paris tz)", () => {
  it("formats time in Europe/Paris regardless of the input offset", () => {
    // 12:00 UTC en été = 14:00 à Paris (UTC+2)
    expect(formatParisTime("2026-07-01T12:00:00Z")).toBe("14:00");
  });

  it("uses the Paris calendar day (handles the midnight shift)", () => {
    // 23:30 UTC le 1er juillet = 01:30 le 2 juillet à Paris
    expect(formatParisDate("2026-07-01T23:30:00Z")).toContain("2 juillet 2026");
  });
});

describe("formatParisShortDate (#1493)", () => {
  it("gives the Paris day of a date stored at midnight in Paris", () => {
    expect(formatParisShortDate("2027-02-05T23:00:00.000Z")).toBe(
      "6 févr. 2027",
    );
  });

  it("returns an unreadable date as is", () => {
    expect(formatParisShortDate("bientôt")).toBe("bientôt");
  });
});
