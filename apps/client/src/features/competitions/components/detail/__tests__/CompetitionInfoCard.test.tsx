import { render } from "@testing-library/react-native";
import React from "react";
import type { AppTheme } from "../../../../../context/ThemeContext";
import type { Competition } from "../../../context/CompetitionContext";
import { mockUseTheme } from "../../../../../__tests__/mocks/mockTheme";
import { CompetitionInfoCard } from "../CompetitionInfoCard";

jest.mock("../../../../../context/ThemeContext", () => ({
  useTheme: () =>
    (
      require("../../../../../__tests__/mocks/mockTheme") as typeof import("../../../../../__tests__/mocks/mockTheme")
    ).mockUseTheme(),
}));

const show = (dates: Pick<Competition, "date" | "endDate">) =>
  render(
    <CompetitionInfoCard
      currentTheme={mockUseTheme().theme as unknown as AppTheme}
      details={{ id: "c1", title: "Open", ...dates } as Competition}
    />,
  );

describe("CompetitionInfoCard (#1493)", () => {
  // The federation stores midnight in Paris: 23:00 UTC the day before, which
  // is the previous day for any phone west of Paris (the tests run in UTC).
  it("gives the Paris day", async () => {
    const { getByText } = await show({
      date: "2027-01-08T23:00:00.000Z",
      endDate: null,
    });
    expect(getByText("9 janvier 2027")).toBeTruthy();
  });

  it("gives the first and the last day", async () => {
    const { getByText } = await show({
      date: "2027-01-08T23:00:00.000Z",
      endDate: "2027-01-09T23:00:00.000Z",
    });
    expect(getByText("Du 9 au 10 janvier 2027")).toBeTruthy();
  });
});
