import { render } from "@testing-library/react-native";
import React from "react";
import { Platform, StyleSheet, Text } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { AppModal } from "../AppModal";
import { SheetView } from "../SheetView";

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

  it("changes nothing on iOS", async () => {
    const { queryByTestId, getByText, getByTestId } = await render(
      <AppModal visible transparent>
        <Text>Contenu</Text>
        <SheetView testID="sheet" />
      </AppModal>,
    );
    expect(getByText("Contenu")).toBeTruthy();
    expect(queryByTestId("app-modal-side-insets")).toBeNull();
    expect(
      StyleSheet.flatten(getByTestId("sheet").props.style),
    ).not.toHaveProperty("paddingTop");
  });
});
