import type { BottomTabBarProps } from "@react-navigation/bottom-tabs";
import { act, render } from "@testing-library/react-native";
import React from "react";
import * as ReactNative from "react-native";
import { Platform } from "react-native";
import { Gesture } from "react-native-gesture-handler";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import {
  getTabItemMetrics,
  getTabLayout,
  TAB_LABEL_FONT_SIZE,
  TAB_LABEL_MAX_FONT_SCALE,
  TabBarWithTransition,
} from "../tab-transition";

jest.mock("expo-glass-effect", () => ({
  GlassView: "GlassView",
  isLiquidGlassAvailable: () => false,
}));

jest.mock("../../context/ThemeContext", () => ({
  useTheme: () => ({
    theme: { primary: "#0077cc", textSecondary: "#999999", surface: "#0f172a" },
    isDark: true,
  }),
}));

const buildProps = (): BottomTabBarProps =>
  ({
    state: {
      index: 0,
      routes: [
        { key: "a", name: "Competitions" },
        { key: "b", name: "Settings" },
      ],
    },
    descriptors: {
      a: { options: { tabBarLabel: "Compétitions" } },
      b: { options: { tabBarLabel: "Réglages" } },
    },
    navigation: { emit: jest.fn(() => ({})), navigate: jest.fn() },
  }) as unknown as BottomTabBarProps;

const renderBar = () =>
  render(<TabBarWithTransition {...buildProps()} onIndexChange={jest.fn()} />);

describe("FloatingGlassTabBar", () => {
  const originalOS = Platform.OS;

  afterEach(() => {
    Platform.OS = originalOS;
  });

  it("sits above the Android navigation bar with an opaque themed surface", async () => {
    Platform.OS = "android";
    (useSafeAreaInsets as jest.Mock).mockReturnValue({
      top: 0,
      right: 0,
      bottom: 48,
      left: 0,
    });
    const { getByTestId, queryByTestId } = await renderBar();

    expect(getByTestId("floating-tab-bar")).toHaveStyle({ bottom: 60 });
    expect(getByTestId("tab-bar-surface")).toHaveStyle({
      backgroundColor: "#0f172a",
    });
    expect(queryByTestId("tab-bar-blur")).toBeNull();
  });

  it("keeps the fixed offset and blur on iOS", async () => {
    Platform.OS = "ios";
    const { getByTestId, queryByTestId } = await renderBar();

    expect(getByTestId("floating-tab-bar")).toHaveStyle({ bottom: 24 });
    expect(getByTestId("tab-bar-blur")).toBeTruthy();
    expect(queryByTestId("tab-bar-surface")).toBeNull();
  });

  // Beta feedback: "Bibliothèque" spilled past the selection capsule with 5
  // tabs on a phone.
  describe("label vs selection capsule", () => {
    it("keeps the label box strictly inside the capsule", () => {
      for (const itemWidth of [57.6, 68.6, 72.2, 96]) {
        const { indicatorWidth, labelWidth } = getTabItemMetrics(itemWidth);
        expect(indicatorWidth).toBeLessThan(itemWidth);
        expect(labelWidth).toBeLessThan(indicatorWidth);
        expect(labelWidth).toBeGreaterThan(0);
      }
    });

    it("never returns negative widths", () => {
      expect(getTabItemMetrics(0)).toEqual({
        indicatorWidth: 0,
        labelWidth: 0,
      });
    });

    it("bounds each label in a fixed-width, clipping box with capped font scaling (5 tabs on a 375pt phone)", async () => {
      Platform.OS = "ios";
      const dims = jest
        .spyOn(ReactNative, "useWindowDimensions")
        .mockReturnValue({ width: 375, height: 812, scale: 3, fontScale: 1 });
      const keys = ["a", "b", "c", "d", "e"];
      const props = {
        state: {
          index: 3,
          routes: keys.map((key) => ({ key, name: key })),
        },
        descriptors: Object.fromEntries(
          keys.map((key) => [
            key,
            { options: { tabBarLabel: "Bibliothèque" } },
          ]),
        ),
        navigation: { emit: jest.fn(() => ({})), navigate: jest.fn() },
      } as unknown as BottomTabBarProps;

      try {
        const { getByTestId, getAllByText } = await render(
          <TabBarWithTransition {...props} onIndexChange={jest.fn()} />,
        );
        // pill = min(5 * 96 + 16, 375 - 32) = 343, same labels → slot 68.6
        const { labelWidth } = getTabItemMetrics(343 / 5);
        const box = getByTestId("tab-label-box-d");
        expect(box).toHaveStyle({ width: labelWidth, overflow: "hidden" });
        const label = getAllByText("Bibliothèque")[3];
        expect(label.props.numberOfLines).toBe(1);
        // Readable size that follows Dynamic Type, with a cap (audit #847).
        expect(label.props.allowFontScaling).not.toBe(false);
        // No room left to grow: these labels already fill their slots.
        expect(label.props.maxFontSizeMultiplier).toBe(1);
        expect(label).toHaveStyle({ fontSize: TAB_LABEL_FONT_SIZE });
        expect(TAB_LABEL_FONT_SIZE).toBeGreaterThanOrEqual(11);
      } finally {
        dims.mockRestore();
      }
    });
  });

  // Slots have different widths, so the drag must follow their real positions.
  it.each([
    ["the closest tab", (distance: number) => distance * 0.6, "Settings"],
    ["the last tab past the end", () => 5000, "Settings"],
    ["the starting tab on a short drag", (d: number) => d * 0.4, null],
  ])("drags the capsule and settles on %s", async (_, drag, expected) => {
    const panSpy = jest.spyOn(Gesture, "Pan");
    const props = buildProps();
    try {
      await render(
        <TabBarWithTransition {...props} onIndexChange={jest.fn()} />,
      );
      const pan = panSpy.mock.results[0].value as Record<
        "onBegin" | "onUpdate" | "onEnd" | "onFinalize",
        jest.Mock
      >;
      const { slots } = getTabLayout(["Compétitions", "Réglages"], 208);

      await act(async () => {
        pan.onBegin.mock.calls[0][0]();
        pan.onUpdate.mock.calls[0][0]({ translationX: drag(slots[1].x) });
        pan.onEnd.mock.calls[0][0]();
        pan.onFinalize.mock.calls[0][0]();
      });

      if (expected) {
        expect(props.navigation.navigate).toHaveBeenCalledWith(expected);
      } else {
        expect(props.navigation.navigate).not.toHaveBeenCalled();
      }
    } finally {
      panSpy.mockRestore();
    }
  });

  describe("getTabLayout", () => {
    // Widths of the real labels at 11pt (DM Sans Medium), measured from the font.
    const LICENSEE_TABS: Record<string, number> = {
      Carrière: 42,
      Licence: 39,
      Musiques: 49.7,
      Événements: 64,
      Réglages: 45.7,
    };
    const labels = Object.keys(LICENSEE_TABS);

    it.each([360, 375, 390, 393, 412, 430])(
      "shows the 5 licensee labels in full on a %ipt wide phone, even with larger text",
      (screenWidth) => {
        const pillWidth = Math.min(496, screenWidth - 32);
        const { slots, maxFontScale } = getTabLayout(labels, pillWidth);

        expect(maxFontScale).toBeGreaterThanOrEqual(1);
        expect(maxFontScale).toBeLessThanOrEqual(TAB_LABEL_MAX_FONT_SCALE);
        labels.forEach((label, i) => {
          expect(
            getTabItemMetrics(slots[i].width).labelWidth,
          ).toBeGreaterThanOrEqual(LICENSEE_TABS[label] * maxFontScale);
        });
      },
    );

    it("fills the pill with contiguous slots of at least 44pt", () => {
      const { slots } = getTabLayout(
        ["Club", "Licence", "Événements", "Scanner", "Réglages"],
        343,
      );

      slots.forEach((slot, i) => {
        expect(slot.width).toBeGreaterThanOrEqual(44);
        const previous = i === 0 ? { x: 0, width: 0 } : slots[i - 1];
        expect(slot.x).toBeCloseTo(previous.x + previous.width);
      });
      expect(slots[4].x + slots[4].width).toBeCloseTo(343);
    });
  });
});
