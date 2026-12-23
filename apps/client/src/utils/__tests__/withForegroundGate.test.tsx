import { act, render, screen } from "@testing-library/react-native";
import React from "react";
import { AppState, type AppStateStatus, Platform, Text } from "react-native";
import { withForegroundGate } from "../withForegroundGate";

const Gated = withForegroundGate(() => <Text>app</Text>);

describe("withForegroundGate (#40)", () => {
  const originalOS = Platform.OS;
  let current: AppStateStatus;
  let emit: (status: AppStateStatus) => void;
  const remove = jest.fn();

  beforeEach(() => {
    remove.mockClear();
    emit = () => undefined;
    Platform.OS = "ios";
    Object.defineProperty(AppState, "currentState", {
      configurable: true,
      get: () => current,
    });
    jest
      .spyOn(AppState, "addEventListener")
      .mockImplementation((_type, listener) => {
        emit = listener;
        return { remove };
      });
  });

  afterEach(() => {
    Platform.OS = originalOS;
    jest.restoreAllMocks();
  });

  it.each(["active", "inactive", "unknown"] as const)(
    "mounts the app right away when the launch state is %s",
    async (status) => {
      current = status;
      await render(<Gated />);
      expect(screen.getByText("app")).toBeTruthy();
    },
  );

  it("does not mount the app on an iOS background launch", async () => {
    current = "background";
    await render(<Gated />);
    expect(screen.queryByText("app")).toBeNull();
  });

  it("mounts the app when it is opened after a background launch, and keeps it", async () => {
    current = "background";
    await render(<Gated />);

    await act(async () => emit("active"));
    expect(screen.getByText("app")).toBeTruthy();
    expect(remove).toHaveBeenCalledTimes(1);

    await act(async () => emit("background"));
    expect(screen.getByText("app")).toBeTruthy();
  });

  it("does not gate Android, whose headless task never mounts the root", async () => {
    Platform.OS = "android";
    current = "background";
    await render(<Gated />);
    expect(screen.getByText("app")).toBeTruthy();
  });
});
