import {
  firstNameOf,
  formatHeight,
  levelLabel,
  messageDate,
  seekingLabel,
  shortDate,
} from "../partnerSearchCopy";
import {
  refreshOpenConversation,
  registerOpenConversation,
} from "../openConversation";
import { parseHeight, toBody, toForm } from "../profileForm";

describe("partner search copy (#8)", () => {
  it("writes heights, levels and what the person seeks", () => {
    expect(formatHeight(168)).toBe("1,68 m");
    expect(formatHeight(205)).toBe("2,05 m");
    expect(
      levelLabel({
        style: "LATIN",
        competitionLevel: "Avancé",
        passportLevel: "BLEU",
      }),
    ).toBe("Latines · Avancé");
    expect(
      levelLabel({
        style: "STANDARD",
        competitionLevel: null,
        passportLevel: "BLEU",
      }),
    ).toBe("Standards · passeport bleu");
    expect(
      levelLabel({
        style: "LATIN",
        competitionLevel: null,
        passportLevel: null,
      }),
    ).toBe("Latines");
    const seeks = (minHeightCm: number | null, maxHeightCm: number | null) =>
      seekingLabel({ seekingRole: "FOLLOWER", minHeightCm, maxHeightCm });
    expect(seeks(null, null)).toBe("Une cavalière");
    expect(seeks(160, 172)).toBe("Une cavalière, de 1,60 m à 1,72 m");
    expect(seeks(160, null)).toBe("Une cavalière, à partir de 1,60 m");
    expect(seeks(null, 172)).toBe("Une cavalière, jusqu'à 1,72 m");
  });

  it("keeps the first name of a compound one", () => {
    expect(firstNameOf("Marie Lou M.")).toBe("Marie Lou");
  });

  it("gives the time today and the date before", () => {
    const now = new Date(2026, 11, 28, 18, 0);
    const today = new Date(2026, 11, 28, 14, 5).toISOString();
    const before = new Date(2026, 11, 3, 9, 30).toISOString();
    expect(shortDate(today, now)).toBe("14:05");
    expect(shortDate(before, now)).toBe("3 déc.");
    expect(messageDate(today, now)).toBe("14:05");
    expect(messageDate(before, now)).toBe("3 déc., 09:30");
  });
});

describe("partner profile form (#8)", () => {
  it.each([
    ["170", 170],
    ["1,70", 170],
    ["1.7 m", 170],
    ["168 cm", 168],
  ])("reads the height %p", (text, cm) => {
    expect(parseHeight(text)).toBe(cm);
  });

  it.each(["", "grand", "1,7,0", "-170"])("refuses the height %p", (text) => {
    expect(parseHeight(text)).toBeNaN();
  });

  const complete = {
    ...toForm(null),
    styles: ["LATIN" as const],
    danceRole: "LEADER" as const,
    seekingRole: "FOLLOWER" as const,
    goal: "COMPETITION" as const,
    height: "182",
    region: "Occitanie" as const,
  };

  it("sends empty optional answers as null", () => {
    expect(toBody({ ...complete, about: "  " })).toEqual({
      body: {
        visible: true,
        styles: ["LATIN"],
        danceRole: "LEADER",
        seekingRole: "FOLLOWER",
        goal: "COMPETITION",
        heightCm: 182,
        minHeightCm: null,
        maxHeightCm: null,
        region: "Occitanie",
        about: null,
      },
    });
  });

  it.each([
    [{ styles: [] }, /danse/],
    [{ danceRole: null }, /rôle/],
    [{ seekingRole: null }, /cherchez/],
    [{ goal: null }, /objectif/],
    [{ height: "17" }, /votre taille/],
    [{ minHeight: "abc" }, /recherchée/],
    [{ minHeight: "180", maxHeight: "160" }, /dépasse/],
    [{ region: null }, /région/],
  ])("says what is missing (%p)", (patch, problem) => {
    expect(toBody({ ...complete, ...patch })).toEqual({
      problem: expect.stringMatching(problem),
    });
  });
});

describe("conversation on screen (#8)", () => {
  it("refreshes on its own pushes only, until it is closed", () => {
    const refresh = jest.fn();
    const push = (matchId?: string) =>
      refreshOpenConversation({ type: "PARTNER_SEARCH", matchId });
    expect(push("m1")).toBe(false);
    const close = registerOpenConversation("m1", refresh);
    expect(push("m2")).toBe(false);
    expect(push()).toBe(false);
    expect(refreshOpenConversation(undefined)).toBe(false);
    expect(push("m1")).toBe(true);
    expect(refresh).toHaveBeenCalledTimes(1);
    close();
    expect(push("m1")).toBe(false);
  });
});
