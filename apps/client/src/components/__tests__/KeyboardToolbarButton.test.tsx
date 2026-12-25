import { fireEvent, render, screen } from "@testing-library/react-native";
import { Text } from "react-native";
import { KeyboardToolbarButton } from "../KeyboardToolbarButton";

jest.mock("../../context/ThemeContext", () => ({
  useTheme: () => ({ isDark: false }),
}));

const renderButton = (label: string, disabled = false) => {
  const onPress = jest.fn();
  return render(
    <KeyboardToolbarButton
      accessibilityLabel={label}
      accessibilityHint="Library hint"
      disabled={disabled}
      onPress={onPress}
      testID="toolbar-button"
    >
      <Text>x</Text>
    </KeyboardToolbarButton>,
  ).then(() => onPress);
};

describe("KeyboardToolbarButton", () => {
  // The library's own English names, as it passes them.
  it.each([
    ["Previous", "Champ précédent", "Passe au champ précédent"],
    ["Next", "Champ suivant", "Passe au champ suivant"],
    ["Done", "Terminé", "Ferme le clavier"],
  ])("speaks « %s » in French", async (label, french, hint) => {
    const onPress = await renderButton(label);

    const button = screen.getByLabelText(french);
    expect(button.props.accessibilityHint).toBe(hint);
    await fireEvent.press(button);
    expect(onPress).toHaveBeenCalledTimes(1);
  });

  it("keeps a name it does not know", async () => {
    await renderButton("Other");
    expect(screen.getByLabelText("Other")).toBeTruthy();
  });

  it("says when it is disabled, and does nothing", async () => {
    const onPress = await renderButton("Next", true);

    const button = screen.getByLabelText("Champ suivant");
    expect(button.props.accessibilityState).toEqual({ disabled: true });
    await fireEvent.press(button);
    expect(onPress).not.toHaveBeenCalled();
  });

  // Fails when an update of the library renames a button: update FRENCH.
  it("covers the names the library uses today", () => {
    const { readFileSync } = jest.requireActual<typeof import("fs")>("fs");
    const { dirname, join } = jest.requireActual<typeof import("path")>("path");
    const root = dirname(
      require.resolve("react-native-keyboard-controller/package.json"),
    );
    const names = ["Prev", "Next", "Done"].map((file) => {
      const source = readFileSync(
        join(
          root,
          "src/components/KeyboardToolbar/compound/components",
          `${file}.tsx`,
        ),
        "utf8",
      );
      return /accessibilityLabel="([^"]+)"/.exec(source)?.[1];
    });
    expect(names).toEqual(["Previous", "Next", "Done"]);
  });
});
