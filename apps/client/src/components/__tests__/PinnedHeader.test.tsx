import { fireEvent, render } from "@testing-library/react-native";
import React from "react";
import { Platform, Text, type useWindowDimensions } from "react-native";
import {
  PINNED_HEADER_BAR,
  PINNED_HEADER_FADE,
  PinnedHeader,
} from "../PinnedHeader";

jest.mock("@react-native-masked-view/masked-view", () => {
  const { View } = jest.requireActual("react-native");
  return { __esModule: true, default: View };
});

jest.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 47, bottom: 34, left: 0, right: 0 }),
}));

// `AppText`, rendu par la barre de titre, lit le thème par contexte.
jest.mock("../../context/ThemeContext", () => ({
  useTheme: () => ({
    theme: { text: "#000", textSecondary: "#666", border: "#ccc" },
    isDark: false,
  }),
}));

const theme = { text: "#000", border: "#ccc" } as never;

const renderHeader = (onHeightChange?: (h: number) => void) =>
  render(
    <PinnedHeader
      theme={theme}
      isDark={false}
      title="Notifications"
      onHeightChange={onHeightChange}
    >
      <Text>Filtres</Text>
    </PinnedHeader>,
  );

describe("PinnedHeader", () => {
  it.each([
    [1, 390, 1],
    [2, 390, 4],
    [2, 844, 2],
  ])(
    "at text scale %s, %s px wide, the title between buttons has %s line(s) (#1541)",
    async (fontScale, width, lines) => {
      const spy = jest
        .spyOn(
          jest.requireActual<{ default: typeof useWindowDimensions }>(
            "react-native/Libraries/Utilities/useWindowDimensions",
          ),
          "default",
        )
        .mockReturnValue({ width, height: 844, scale: 3, fontScale });
      const { getByText, getAllByText } = await render(
        <PinnedHeader
          theme={theme}
          isDark={false}
          title="Trophée"
          left={<Text>Retour</Text>}
          right={<Text>Partager</Text>}
        />,
      );
      expect(getByText("Trophée").props.numberOfLines).toBe(lines);
      // With a line of its own, the title comes after the buttons.
      const order = getAllByText(/Retour|Trophée|Partager/).map(
        (text) => text.props.children as string,
      );
      expect(order.at(-1)).toBe(lines === 4 ? "Trophée" : "Partager");
      spy.mockRestore();
    },
  );

  it("affiche le titre et le contenu épinglé", async () => {
    const { getByText } = await renderHeader();

    expect(getByText("Notifications")).toBeTruthy();
    expect(getByText("Filtres")).toBeTruthy();
  });

  /**
   * Le cœur du correctif : les écrans calent leur liste sur cette valeur, donc
   * elle doit décrire ce qui est VISIBLE — fondu compris — et pas la boîte du
   * contenu. Avant, la liste commençait 28 px trop haut, soit à l'intérieur du
   * fondu : le premier élément passait sous l'en-tête.
   */
  it("remonte la hauteur du contenu PLUS le fondu qui déborde dessous", async () => {
    const onHeightChange = jest.fn();
    const { getByTestId } = await renderHeader(onHeightChange);

    await fireEvent(getByTestId("pinned-header-content"), "layout", {
      nativeEvent: { layout: { height: 120 } },
    });

    expect(onHeightChange).toHaveBeenCalledWith(120 + PINNED_HEADER_FADE);
  });

  // Retour bêta : 28 px de fondu laissaient un vide sous les en-têtes des
  // listes (Compétitions, Bibliothèque). Un fondu court remonte les listes.
  it("garde un fondu court sous l'en-tête", () => {
    expect(PINNED_HEADER_FADE).toBeLessThanOrEqual(12);
  });

  it("floute plus légèrement le contenu qui passe dessous", async () => {
    const { getByTestId, rerender } = await renderHeader();
    expect(getByTestId("pinned-header-blur").props.intensity).toBe(50);

    await rerender(
      <PinnedHeader theme={theme} isDark title="Notifications">
        <Text>Filtres</Text>
      </PinnedHeader>,
    );
    expect(getByTestId("pinned-header-blur").props.intensity).toBe(35);
  });

  // `onHeightChange` est optionnel : plusieurs écrans montent l'en-tête sans
  // s'en servir, et la mesure ne doit pas les faire tomber.
  it("survit à une mesure quand l'écran ne s'intéresse pas à la hauteur", async () => {
    const { getByTestId, getByText } = await renderHeader();

    await fireEvent(getByTestId("pinned-header-content"), "layout", {
      nativeEvent: { layout: { height: 90 } },
    });

    expect(getByText("Notifications")).toBeTruthy();
  });

  it("publie la hauteur de barre que les écrans utilisent comme estimation", () => {
    expect(PINNED_HEADER_BAR).toBe(56);
  });

  // expo-blur does not blur on Android: scrolling text showed through (#1490).
  it.each([
    ["android", "pinned-header-surface", "pinned-header-blur"],
    ["ios", "pinned-header-blur", "pinned-header-surface"],
  ] as const)("on %s, backs the title with %s", async (os, shown, absent) => {
    const platform = jest.replaceProperty(Platform, "OS", os);
    const { getByTestId, queryByTestId } = await renderHeader();
    expect(getByTestId(shown)).toBeTruthy();
    expect(queryByTestId(absent)).toBeNull();
    platform.restore();
  });
});
