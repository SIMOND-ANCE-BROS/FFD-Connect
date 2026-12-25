import { act, fireEvent, render } from "@testing-library/react-native";
import React from "react";
import { Keyboard, Platform, StyleSheet, Text } from "react-native";
import { DialogKeyboardView } from "../DialogKeyboardView";

type FrameListener = (event: unknown) => void;

describe("DialogKeyboardView (#1330)", () => {
  afterEach(() => jest.restoreAllMocks());

  it.each([
    ["ios", "keyboardWillShow"],
    ["android", "keyboardDidShow"],
  ] as const)(
    "leaves the height of the open keyboard free under the card on %s",
    async (os, showEvent) => {
      jest.replaceProperty(Platform, "OS", os);
      const listeners = new Map<string, FrameListener>();
      jest.spyOn(Keyboard, "addListener").mockImplementation(((
        name: string,
        listener: FrameListener,
      ) => {
        listeners.set(name, listener);
        return { remove: jest.fn() };
      }) as unknown as typeof Keyboard.addListener);

      const { getByTestId, getByText } = await render(
        <DialogKeyboardView>
          <Text>card</Text>
        </DialogKeyboardView>,
      );
      const view = () => getByTestId("dialog-keyboard-view");
      const paddingBottom = () =>
        StyleSheet.flatten(view().props.style).paddingBottom;

      // Inside an overlay with a 24pt margin, on an 812pt screen.
      await fireEvent(view(), "layout", {
        persist: jest.fn(),
        nativeEvent: { layout: { x: 24, y: 24, width: 327, height: 764 } },
      });
      expect(paddingBottom()).toBe(0);

      await act(async () => {
        listeners.get(showEvent)?.({
          duration: 0,
          easing: "keyboard",
          endCoordinates: { screenX: 0, screenY: 476, width: 375, height: 336 },
        });
        await Promise.resolve();
      });
      // The view ends at 788pt and the keyboard starts at 476pt.
      expect(paddingBottom()).toBe(312);
      expect(getByText("card")).toBeTruthy();
    },
  );

  it("lets touches beside the card through to the backdrop", async () => {
    const { getByTestId } = await render(
      <DialogKeyboardView>
        <Text>card</Text>
      </DialogKeyboardView>,
    );
    expect(getByTestId("dialog-keyboard-view").props.pointerEvents).toBe(
      "box-none",
    );
  });

  it("keeps a bottom sheet full width, at the bottom", async () => {
    const { getByTestId } = await render(
      <DialogKeyboardView placement="bottom">
        <Text>sheet</Text>
      </DialogKeyboardView>,
    );
    const style = StyleSheet.flatten(
      getByTestId("dialog-keyboard-view").props.style,
    );
    expect(style.justifyContent).toBe("flex-end");
    expect(style.alignItems).toBeUndefined();
  });
});
