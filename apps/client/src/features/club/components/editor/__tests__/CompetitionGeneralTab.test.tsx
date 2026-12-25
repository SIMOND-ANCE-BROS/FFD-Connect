import { act, fireEvent, render, waitFor } from "@testing-library/react-native";
import React, { useState } from "react";
import { mockUseTheme } from "../../../../../__tests__/mocks/mockTheme";
import { CompetitionGeneralTab } from "../CompetitionGeneralTab";

// The real address field: a version of it crashed the whole editor (#1264).
jest.unmock("react-native-google-places-autocomplete");

jest.mock("../../../../../context/ThemeContext", () => ({
  useTheme: () =>
    (
      require("../../../../../__tests__/mocks/mockTheme") as typeof import("../../../../../__tests__/mocks/mockTheme")
    ).mockUseTheme(),
}));

/** Answers every address search with one suggestion. */
class FakeRequest {
  static urls: string[] = [];
  onreadystatechange: (() => void) | null = null;
  readyState = 0;
  status = 0;
  responseText = "";
  open(_method: string, url: string) {
    FakeRequest.urls.push(url);
  }
  setRequestHeader() {}
  abort() {}
  send() {
    this.readyState = 4;
    this.status = 200;
    this.responseText = JSON.stringify({
      predictions: [
        { description: "Gymnase des Essais, Lyon", place_id: "place-1" },
      ],
    });
    this.onreadystatechange?.();
  }
}

const Editor = () => {
  const [location, setLocation] = useState("");
  return (
    <CompetitionGeneralTab
      theme={mockUseTheme().theme}
      isEvent={false}
      status="UPCOMING"
      setStatus={jest.fn()}
      competitionType="PROXIMITY"
      setCompetitionType={jest.fn()}
      majorSubType={null}
      setMajorSubType={jest.fn()}
      title=""
      setTitle={jest.fn()}
      date={new Date("2027-01-10")}
      showDatePicker={false}
      setShowDatePicker={jest.fn()}
      dateText=""
      onDateChange={jest.fn()}
      location={location}
      setLocation={setLocation}
      eventsDescription=""
      setEventsDescription={jest.fn()}
    />
  );
};

describe("CompetitionGeneralTab", () => {
  const realRequest = global.XMLHttpRequest;

  beforeEach(() => {
    FakeRequest.urls = [];
    global.XMLHttpRequest = FakeRequest as unknown as typeof XMLHttpRequest;
  });
  afterEach(() => {
    global.XMLHttpRequest = realRequest;
  });

  it("fills the venue with the chosen address suggestion", async () => {
    const { findByText, getByLabelText } = await render(<Editor />);
    const venue = () => getByLabelText("Lieu");

    await fireEvent(venue(), "focus");
    await fireEvent.changeText(venue(), "Gymnase");
    expect(venue().props.value).toBe("Gymnase");

    await fireEvent.press(await findByText("Gymnase des Essais, Lyon"));

    await waitFor(() =>
      expect(venue().props.value).toBe("Gymnase des Essais, Lyon"),
    );
    expect(FakeRequest.urls[0]).toContain("input=Gymnase");
  });
});
