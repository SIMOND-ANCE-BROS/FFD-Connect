import { render } from "@testing-library/react-native";
import React from "react";
import type { useWindowDimensions } from "react-native";
import { WrappingText } from "../WrappingText";

jest.mock("../../context/ThemeContext", () => ({
  useTheme: () => ({ theme: { text: "#000", textSecondary: "#666" } }),
}));

describe("WrappingText (#22)", () => {
  afterEach(() => jest.restoreAllMocks());

  it.each([
    [1, 1],
    [1.2, 1],
    [2, 3],
  ])("at text scale %s, shows up to %s line(s)", async (fontScale, lines) => {
    jest
      .spyOn(
        jest.requireActual<{ default: typeof useWindowDimensions }>(
          "react-native/Libraries/Utilities/useWindowDimensions",
        ),
        "default",
      )
      .mockReturnValue({ width: 390, height: 844, scale: 3, fontScale });
    const { getByText } = await render(
      <WrappingText>Trophée des Séniors</WrappingText>,
    );
    expect(getByText("Trophée des Séniors").props.numberOfLines).toBe(lines);
  });

  it("follows a change of the setting while the text is shown", async () => {
    const at = (fontScale: number) =>
      jest
        .spyOn(
          jest.requireActual<{ default: typeof useWindowDimensions }>(
            "react-native/Libraries/Utilities/useWindowDimensions",
          ),
          "default",
        )
        .mockReturnValue({ width: 390, height: 844, scale: 3, fontScale });
    at(1);
    const { getByText, rerender } = await render(
      <WrappingText testID="name">Trophée</WrappingText>,
    );
    at(2);
    await rerender(<WrappingText testID="name">Trophée</WrappingText>);
    expect(getByText("Trophée").props.numberOfLines).toBe(3);
  });
});
