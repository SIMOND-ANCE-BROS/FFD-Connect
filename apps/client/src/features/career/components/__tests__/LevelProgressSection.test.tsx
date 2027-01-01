import { render } from "@testing-library/react-native";
import React from "react";
import { StyleSheet } from "react-native";
import type {
  CareerLevelProgress,
  CareerLevelTrack,
} from "../../../../services/api/career-api";
import { theme } from "../../../../theme";
import { LevelProgressSection } from "../LevelProgressSection";

jest.mock("../../../../components/AppText");

const progress = (
  track: Partial<CareerLevelTrack> = {},
): CareerLevelProgress => ({
  rulesYear: 2025,
  tracks: [
    {
      discipline: "Latin",
      ageGroup: "Adulte",
      level: "Avancé",
      nextLevel: "International",
      conditions: [
        { kind: "POINTS", current: 300, target: 750 },
        { kind: "CRITERIUM", current: 1, target: 1 },
        { kind: "PASSPORT", current: 0, target: 1, required: "ROUGE" },
      ],
      resultsWithoutPoints: 0,
      pointsSince: null,
      ...track,
    },
  ],
});

const show = (value: CareerLevelProgress | null | undefined) =>
  render(<LevelProgressSection theme={theme.light} progress={value} />);

describe("LevelProgressSection (#6)", () => {
  it.each([
    ["an older backend", undefined],
    ["nothing loaded", null],
    ["no track", { rulesYear: 2025, tracks: [] }],
  ])("is hidden with %s", async (_name, value) => {
    const { queryByTestId } = await show(value);
    expect(queryByTestId("level-progress-section")).toBeNull();
  });

  it("shows the points left, the gauge and where the rules come from", async () => {
    const { getByText, getByTestId, queryByText } = await show(progress());
    expect(getByText("300 sur 750. Encore 450 points.")).toBeTruthy();
    expect(
      StyleSheet.flatten(getByTestId("level-gauge-POINTS").props.style).width,
    ).toBe("40%");
    expect(getByText("Participation enregistrée.")).toBeTruthy();
    expect(getByText(/^Couleur rouge demandée/)).toBeTruthy();
    expect(getByText(/règlement technique 2025/)).toBeTruthy();
    expect(queryByText(/Points comptés depuis/)).toBeNull();
  });

  it("says since when points count and which ones are missing", async () => {
    const { getByText } = await show(
      progress({
        pointsSince: "2026-09-10T10:00:00.000Z",
        resultsWithoutPoints: 2,
      }),
    );
    expect(getByText(/depuis le 10\/09\/2026/)).toBeTruthy();
    expect(getByText(/2 résultats sans nombre de couples/)).toBeTruthy();
  });

  it("never fills the gauge past its end", async () => {
    const { getByTestId, getByText } = await show(
      progress({
        level: "Intermédiaire",
        nextLevel: "Avancé",
        conditions: [{ kind: "EVENTS", current: 12, target: 10 }],
      }),
    );
    expect(
      StyleSheet.flatten(getByTestId("level-gauge-EVENTS").props.style).width,
    ).toBe("100%");
    expect(getByText("12 épreuves sur 10 demandées.")).toBeTruthy();
  });

  it.each([
    [0, /^Aucune épreuve enregistrée cette saison/],
    [1, /^Participation enregistrée cette saison/],
  ])("beginner with %i event", async (current, text) => {
    const { getByText } = await show(
      progress({ conditions: [{ kind: "EVENTS", current, target: 1 }] }),
    );
    expect(getByText(text)).toBeTruthy();
  });
});
