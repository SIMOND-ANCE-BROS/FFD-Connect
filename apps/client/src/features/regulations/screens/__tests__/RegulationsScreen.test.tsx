import { fireEvent, render, screen } from "@testing-library/react-native";
import React from "react";
import { RegulationsScreen } from "../RegulationsScreen";

jest.mock("@react-navigation/native", () => ({
  ...jest.requireActual("@react-navigation/native"),
  useNavigation: () => ({ goBack: jest.fn() }),
}));

jest.mock("../../../../context/ThemeContext", () => ({
  useTheme: () =>
    (
      require("../../../../__tests__/mocks/mockTheme") as typeof import("../../../../__tests__/mocks/mockTheme")
    ).mockUseTheme(),
}));

describe("RegulationsScreen", () => {
  it("says which version is shown and that the official text prevails", async () => {
    await render(<RegulationsScreen />);
    expect(screen.getByText(/applicables au 1er septembre 2025/)).toBeTruthy();
    expect(screen.getByText(/fait foi/)).toBeTruthy();
  });

  it("shows the matching passage, then the whole article on tap", async () => {
    await render(<RegulationsScreen />);
    await fireEvent.changeText(
      screen.getByTestId("regulations-search"),
      "affichage",
    );
    expect(screen.getByTestId("regulation-13")).toBeTruthy();
    expect(screen.queryByTestId("regulation-1")).toBeNull();
    expect(screen.getByText("affichage")).toBeTruthy();

    await fireEvent.press(screen.getByTestId("regulation-13"));
    expect(
      screen.getByTestId("regulation-13").props.accessibilityState,
    ).toEqual(expect.objectContaining({ expanded: true }));
  });

  it("filters by topic, and a second tap removes the filter", async () => {
    await render(<RegulationsScreen />);
    const chip = () => screen.getByTestId("regulations-topic-OFFICIALS");
    await fireEvent.press(chip());
    expect(screen.queryByTestId("regulation-1")).toBeNull();
    expect(screen.getByTestId("regulation-10")).toBeTruthy();
    await fireEvent.press(chip());
    expect(screen.getByTestId("regulation-1")).toBeTruthy();
  });

  it("says which rulebook, and which page, an answer comes from (#1562)", async () => {
    await render(<RegulationsScreen />);
    await fireEvent.changeText(
      screen.getByTestId("regulations-search"),
      "tenue junior i",
    );
    expect(
      screen.getByText("Règlement technique, annexe 2.2, page 30"),
    ).toBeTruthy();

    await fireEvent.changeText(
      screen.getByTestId("regulations-search"),
      "affichage",
    );
    expect(screen.getByText("Règlement sportif, article 13")).toBeTruthy();
  });

  it("explains an empty result", async () => {
    await render(<RegulationsScreen />);
    await fireEvent.changeText(
      screen.getByTestId("regulations-search"),
      "trampoline",
    );
    expect(screen.getByTestId("regulations-empty")).toBeTruthy();
  });
});
