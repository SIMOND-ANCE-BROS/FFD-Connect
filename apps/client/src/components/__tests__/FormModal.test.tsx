import { fireEvent, render, screen } from "@testing-library/react-native";
import React from "react";
import { ScrollView, Text, TextInput } from "react-native";
import type { AppTheme } from "../../context/ThemeContext";
import { mockUseTheme } from "../../__tests__/mocks/mockTheme";
import { FormModal } from "../FormModal";

jest.mock("../../context/ThemeContext", () => ({
  useTheme: () =>
    (
      require("../../__tests__/mocks/mockTheme") as typeof import("../../__tests__/mocks/mockTheme")
    ).mockUseTheme(),
}));

const show = () =>
  render(
    <FormModal
      theme={mockUseTheme().theme as unknown as AppTheme}
      title="Signaler"
      submitTitle="Envoyer"
      onSubmit={() => Promise.resolve()}
      onClose={jest.fn()}
      testID="form"
    >
      <Text>Précisions</Text>
    </FormModal>,
  );
const shrinkTo = (height: number) =>
  fireEvent(screen.getByTestId("form-scroll"), "layout", {
    nativeEvent: { layout: { x: 0, y: 0, width: 300, height } },
  });

describe("FormModal with the keyboard open (#1490)", () => {
  afterEach(() => jest.restoreAllMocks());

  it("keeps the buttons out of the scrolling part", async () => {
    await show();
    const names = [];
    let node = screen.getByTestId("form-submit").parent;
    while (node) {
      names.push(node.props.testID as string | undefined);
      node = node.parent;
    }
    expect(names).toContain("form");
    expect(names).not.toContain("form-scroll");
  });

  it("scrolls to the focused field once the dialog has shrunk", async () => {
    const scrollTo = jest
      .spyOn(ScrollView.prototype as { scrollTo: () => void }, "scrollTo")
      .mockImplementation(() => undefined);
    jest.spyOn(TextInput.State, "currentlyFocusedInput").mockReturnValue({
      measureLayout: (
        _to: unknown,
        done: (x: number, y: number, w: number, h: number) => void,
      ) => done(0, 400, 300, 48),
    } as never);
    await show();
    await shrinkTo(200);
    expect(scrollTo).toHaveBeenLastCalledWith({ y: 260, animated: false });
  });
});
