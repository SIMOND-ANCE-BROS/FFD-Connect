import { act, fireEvent, render, screen } from "@testing-library/react-native";
import React from "react";
import { AccessibilityInfo } from "react-native";
import type { AppTheme } from "../../../../context/ThemeContext";
import { A11Y_FOCUS_DELAY_MS } from "../../../../utils/a11yFocus";
import type { LayoutItem } from "../../hooks/useClubCompetitionEditorLogic";
import { LayoutCanvas } from "../LayoutCanvas";

jest.mock("react-native-reanimated", () => ({
  __esModule: true,
  ...require("../../../../__tests__/mocks/mockReanimated"),
  useDerivedValue: (read: () => unknown) => ({ value: read() }),
}));
jest.mock("react-native-gesture-handler", () => {
  const mock = require("../../../../__tests__/mocks/mockGestureHandler");
  return {
    ...mock,
    Gesture: { ...mock.mockGesture, Pinch: () => mock.mockGesture },
  };
});
jest.mock("../../../../components/AppText");

const theme = {
  background: "#fff",
  surface: "#fff",
  text: "#111",
  textSecondary: "#666",
  primary: "#004481",
  secondary: "#0088ce",
  accent: "#e30613",
  border: "#ddd",
} as unknown as AppTheme;

const table: LayoutItem = {
  id: "t1",
  type: "TABLE",
  label: "Table 1",
  capacity: 2,
  x: 30,
  y: 20,
  width: 10,
  height: 10,
  lockedSeats: [],
};

describe("LayoutCanvas — screen reader focus (#22)", () => {
  const onEditElement = jest.fn();
  let sendEvent: jest.SpyInstance;

  beforeEach(async () => {
    jest.clearAllMocks();
    jest.useFakeTimers();
    sendEvent = jest
      .spyOn(AccessibilityInfo, "sendAccessibilityEvent")
      .mockImplementation(() => {});
    await render(
      <LayoutCanvas
        layoutItems={[table]}
        theme={theme}
        onAddElement={jest.fn()}
        onEditElement={onEditElement}
        onPositionChange={jest.fn()}
        onToggleSeatLock={jest.fn()}
        onCycleOrientation={jest.fn()}
      />,
    );
    await fireEvent(
      screen.getByTestId("layout-item-t1"),
      "accessibilityAction",
      { nativeEvent: { actionName: "activate" } },
    );
  });

  afterEach(() => {
    sendEvent.mockRestore();
    jest.useRealTimers();
  });

  const waitForFocus = () =>
    act(async () => {
      jest.advanceTimersByTime(A11Y_FOCUS_DELAY_MS + 1);
    });

  it("goes back to the block when the details close", async () => {
    await fireEvent.press(screen.getByTestId("item-popup-backdrop"));
    await waitForFocus();
    expect(sendEvent).toHaveBeenCalledTimes(1);
    expect(sendEvent).toHaveBeenCalledWith(expect.anything(), "focus");
  });

  it("does not steal the focus from the editor opened by « Modifier »", async () => {
    await fireEvent.press(screen.getByLabelText("Modifier"));
    await waitForFocus();
    expect(onEditElement).toHaveBeenCalledWith(table);
    expect(sendEvent).not.toHaveBeenCalled();
  });
});
