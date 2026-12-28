import { render } from "@testing-library/react-native";
import React from "react";
import { Text } from "react-native";
import { FormScrollView } from "../FormScrollView";
import { KEYBOARD_TOOLBAR_SPACE } from "../keyboardSpace";

const offsetOf = async (roomBelowField?: number) => {
  const { getByTestId } = await render(
    <FormScrollView testID="form" roomBelowField={roomBelowField}>
      <Text>Champ</Text>
    </FormScrollView>,
  );
  return getByTestId("form").props.bottomOffset as number;
};

describe("FormScrollView (#1490)", () => {
  it("keeps the focused field above the keyboard toolbar", async () => {
    expect(await offsetOf()).toBeGreaterThan(KEYBOARD_TOOLBAR_SPACE);
  });

  it("leaves the room asked for under the field", async () => {
    expect(await offsetOf(120)).toBe(KEYBOARD_TOOLBAR_SPACE + 120);
  });
});
