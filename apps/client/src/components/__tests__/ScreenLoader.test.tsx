import { act, render } from "@testing-library/react-native";
import React from "react";
import { SLOW_LOAD_MS, SLOW_LOAD_TEXT, ScreenLoader } from "../ScreenLoader";
import { useWakeStore } from "../../stores/wake.store";

jest.mock("../../context/ThemeContext", () => ({
  useTheme: () => ({ theme: { primary: "#0077cc" }, isDark: false }),
}));

afterEach(() => {
  useWakeStore.setState({ waking: false, visible: false });
});

describe("ScreenLoader", () => {
  it("renders a single centered loader", async () => {
    const { getByTestId } = await render(<ScreenLoader testID="loader" />);
    expect(getByTestId("loader")).toBeTruthy();
  });

  it("is hidden while the blocking wake overlay is shown", async () => {
    useWakeStore.setState({ waking: true, visible: true });
    const { queryByTestId } = await render(<ScreenLoader testID="loader" />);
    expect(queryByTestId("loader")).toBeNull();
  });

  it("stays visible during a silent pre-warm (no overlay)", async () => {
    useWakeStore.setState({ waking: true, visible: false });
    const { getByTestId } = await render(<ScreenLoader testID="loader" />);
    expect(getByTestId("loader")).toBeTruthy();
  });

  it("says the server is starting only once the wait gets long", async () => {
    jest.useFakeTimers();
    try {
      const { getByText, queryByText } = await render(<ScreenLoader />);
      await act(async () => {
        jest.advanceTimersByTime(SLOW_LOAD_MS - 1);
      });
      expect(queryByText(SLOW_LOAD_TEXT)).toBeNull();
      await act(async () => {
        jest.advanceTimersByTime(1);
      });
      expect(getByText(SLOW_LOAD_TEXT)).toBeTruthy();
    } finally {
      jest.useRealTimers();
    }
  });
});
