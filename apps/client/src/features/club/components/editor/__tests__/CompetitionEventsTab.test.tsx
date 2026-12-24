import { render } from "@testing-library/react-native";
import React from "react";
import type { AppTheme } from "../../../../../context/ThemeContext";
import {
  categoryOptionsForKind,
  type EventKind,
} from "../../../hooks/useClubCompetitionEditorLogic.types";
import { CompetitionEventsTab } from "../CompetitionEventsTab";

jest.mock("../../../../../context/ThemeContext", () => ({
  useTheme: () => ({ theme: { surface: "#FFF", textSecondary: "#555" } }),
}));

const theme = {
  surface: "#FFF",
  text: "#111",
  textSecondary: "#555",
} as AppTheme;

const renderForm = (kind: EventKind) =>
  render(
    <CompetitionEventsTab
      theme={theme}
      competitionType="MAJEURE"
      events={[]}
      removeEvent={jest.fn()}
      showEventModal
      setShowEventModal={jest.fn()}
      newEventKind={kind}
      setNewEventKind={jest.fn()}
      newEventType="Couple"
      setNewEventType={jest.fn()}
      newEventCategory="Latine"
      setNewEventCategory={jest.fn()}
      newEventAge="Adulte"
      setNewEventAge={jest.fn()}
      newEventLevel=""
      setNewEventLevel={jest.fn()}
      newEventAgeGroups={[]}
      toggleOpenAgeGroup={jest.fn()}
      newEventOpenLevels={[]}
      toggleOpenLevel={jest.fn()}
      allowedEventKindsForCurrentCompetition={[kind]}
      categoryOptionsForNewEvent={categoryOptionsForKind(kind)}
      levelOptionsForNewEvent={[]}
      ageOptionsForNewEvent={["Adulte"]}
      addEvent={jest.fn()}
    />,
  );

describe("CompetitionEventsTab — disciplines offered (#639)", () => {
  it("offers « 10 danses » for a majeure event", async () => {
    const { getByText } = await renderForm("MAJEURE");
    expect(getByText("Latines")).toBeTruthy();
    expect(getByText("Standards")).toBeTruthy();
    expect(getByText("10 danses")).toBeTruthy();
  });

  it("offers Latines and Standards only for a classificatrice", async () => {
    const { getByText, queryByText } = await renderForm("CLASSIFICATRICE");
    expect(getByText("Standards")).toBeTruthy();
    expect(queryByText("10 danses")).toBeNull();
  });
});
