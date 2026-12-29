import { render } from "@testing-library/react-native";
import React from "react";
import { Platform, StyleSheet, Text } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { AppModal } from "../AppModal";
import { SheetView } from "../SheetView";
import { WindowSidesContext } from "../WindowSides";

describe("modals on a phone held sideways (#1416)", () => {
  const insets = jest.mocked(useSafeAreaInsets);
  beforeEach(() => {
    insets.mockReturnValue({ top: 24, right: 48, bottom: 0, left: 32 });
  });
  afterEach(() => {
    jest.restoreAllMocks();
    insets.mockReturnValue({ top: 0, right: 0, bottom: 0, left: 0 });
  });

  it("keeps a dialog clear of the Android side bar", async () => {
    jest.replaceProperty(Platform, "OS", "android");
    const { getByTestId, getByText } = await render(
      <AppModal visible transparent>
        <Text>Contenu</Text>
      </AppModal>,
    );
    expect(getByText("Contenu")).toBeTruthy();
    expect(
      StyleSheet.flatten(getByTestId("app-modal-side-insets").props.style),
    ).toMatchObject({ marginLeft: 32, marginRight: 48 });
  });

  it("keeps a dialog and a sheet clear of the iPhone notch, sideways too (#22)", async () => {
    const { getByTestId } = await render(
      <WindowSidesContext.Provider value={{ left: 59, right: 21 }}>
        <AppModal visible transparent testID="modal">
          <Text>Contenu</Text>
          <SheetView testID="sheet" />
        </AppModal>
      </WindowSidesContext.Provider>,
    );
    expect(
      StyleSheet.flatten(getByTestId("app-modal-side-insets").props.style),
    ).toMatchObject({ marginLeft: 59, marginRight: 21 });
    const sheet = StyleSheet.flatten(getByTestId("sheet").props.style);
    expect(sheet).toMatchObject({ paddingLeft: 32, paddingRight: 48 });
    // iOS draws a page sheet clear of the status bar by itself.
    expect(sheet).not.toHaveProperty("paddingTop");
    expect(getByTestId("modal").props.supportedOrientations).toContain(
      "landscape-left",
    );
  });
});
