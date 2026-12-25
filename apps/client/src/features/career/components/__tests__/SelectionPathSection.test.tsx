import { render } from "@testing-library/react-native";
import React from "react";
import type {
  CareerSelection,
  CareerSelectionStep,
  CareerSelectionTrack,
} from "../../../../services/api/career-api";
import { theme } from "../../../../theme";
import { SelectionPathSection } from "../SelectionPathSection";

jest.mock("../../../../components/AppText");

const cups = (counted: number, ...steps: CareerSelectionStep[]) => ({
  counted,
  latest: steps.map((step, i) => ({
    id: `cup-${i}`,
    title: `Coupe de France ${i}`,
    date: "2026-11-14T00:00:00.000Z",
    step,
  })),
});

const selection = (track: Partial<CareerSelectionTrack>): CareerSelection => ({
  season: "2026-2027",
  rulesYear: 2025,
  tracks: [
    {
      discipline: "Latin",
      ageGroup: "Adulte",
      regional: "NONE",
      cups: cups(2, "PLAYED", "NONE", "NONE"),
      ...track,
    },
  ],
});

const show = (value: CareerSelection | null | undefined) =>
  render(<SelectionPathSection theme={theme.light} selection={value} />);

describe("SelectionPathSection (#6)", () => {
  it.each([
    ["an older backend", undefined],
    ["nothing loaded", null],
    [
      "no couple event this season",
      { season: "2026-2027", rulesYear: 2025, tracks: [] },
    ],
  ])("is hidden with %s", async (_name, value) => {
    const { queryByTestId } = await show(value);
    expect(queryByTestId("selection-path-section")).toBeNull();
  });

  it("shows the steps, the gauge and where the rules come from", async () => {
    const { getByText, getAllByTestId } = await show(
      selection({ regional: "REGISTERED" }),
    );
    expect(getByText("Championnat régional 2026-2027")).toBeTruthy();
    expect(getByText(/^Inscription confirmée\. .*obligatoire/)).toBeTruthy();
    expect(
      getByText(
        /^1 participation enregistrée sur les 3 dernières\. Vos 2 meilleurs résultats/,
      ),
    ).toBeTruthy();
    expect(getAllByTestId("selection-cup-PLAYED")).toHaveLength(1);
    expect(getAllByTestId("selection-cup-NONE")).toHaveLength(2);
    expect(getByText(/seule sa liste fait foi/)).toBeTruthy();
  });

  it("never says « not done » when the app simply knows nothing", async () => {
    const { getByText } = await show(selection({ cups: cups(2) }));
    expect(getByText(/^Rien d'enregistré dans l'app/)).toBeTruthy();
    expect(getByText(/^Aucune Coupe de France passée dans l'app/)).toBeTruthy();
  });

  it("has no cup step when the regional championship is enough", async () => {
    const { getByText, queryByText } = await show(
      selection({ ageGroup: "Junior I", regional: "PLAYED", cups: null }),
    );
    expect(
      getByText(/^Participation enregistrée\. .*suffit pour être sélectionné/),
    ).toBeTruthy();
    expect(queryByText("Coupes de France")).toBeNull();
  });

  it("Junior II: one result counts", async () => {
    const { getByText } = await show(
      selection({ cups: cups(1, "PLAYED", "PLAYED") }),
    );
    expect(
      getByText(
        /^2 participations enregistrées sur les 2 dernières\. Votre meilleur résultat compte/,
      ),
    ).toBeTruthy();
  });
});
