import { fireEvent, render } from "@testing-library/react-native";
import React from "react";
import {
  FluidSegmentedTab,
  getCapsuleHeight,
  getSegmentFontSize,
  SEGMENT_TEXT_MAX_SCALE,
} from "../FluidSegmentedTab";

// Screen-reader contract of the segmented filter (RGAA, issue #22).

jest.mock("../../context/ThemeContext", () => ({
  useTheme: () => ({
    theme: { surface: "#fff", textSecondary: "#666", dark: false },
    animationsEnabled: true,
  }),
}));

type JsonNode = {
  props?: Record<string, unknown>;
  children?: (JsonNode | string)[] | null;
};

/** True when a host view in the rendered tree carries the given role. */
const hasRole = (node: unknown, role: string): boolean => {
  if (!node || typeof node !== "object") return false;
  if (Array.isArray(node)) return node.some((n) => hasRole(n, role));
  const { props, children } = node as JsonNode;
  if (props?.accessibilityRole === role) return true;
  return (children ?? []).some((child) => hasRole(child, role));
};

describe("FluidSegmentedTab accessibility", () => {
  const options = [
    { label: "À venir", value: "UPCOMING" },
    { label: "Passées", value: "PAST" },
  ];

  it("renders a tab list with the active segment selected", async () => {
    const { getByRole, getAllByRole, toJSON } = await render(
      <FluidSegmentedTab
        options={options}
        activeValue="PAST"
        onChange={jest.fn()}
        testID="status"
      />,
    );
    // The container is not itself focusable (each tab stays reachable).
    expect(hasRole(toJSON(), "tablist")).toBe(true);
    expect(getAllByRole("tab")).toHaveLength(2);
    expect(getByRole("tab", { name: "Passées", selected: true })).toBeTruthy();
    expect(getByRole("tab", { name: "À venir", selected: false })).toBeTruthy();
  });

  it("speaks the full name of an abbreviated segment", async () => {
    const { getByRole, getByText } = await render(
      <FluidSegmentedTab
        options={[
          {
            label: "FFD",
            value: "FRANCE",
            accessibilityLabel: "FFD, compétitions en France",
          },
          { label: "WDSF", value: "WDSF" },
        ]}
        activeValue="WDSF"
        onChange={jest.fn()}
      />,
    );
    expect(getByText("FFD")).toBeTruthy();
    const tab = getByRole("tab", { name: "FFD, compétitions en France" });
    expect(tab.props.accessibilityHint).toBe(
      "Affiche : FFD, compétitions en France",
    );
  });

  it("keeps per-segment testIDs and a 44pt touch area", async () => {
    const onChange = jest.fn();
    const { getByRole } = await render(
      <FluidSegmentedTab
        options={options}
        activeValue="PAST"
        onChange={onChange}
        testID="status"
      />,
    );
    const upcoming = getByRole("tab", { name: "À venir" });
    expect(upcoming.props.testID).toBe("status-UPCOMING");
    expect(upcoming.props.hitSlop).toEqual({ top: 4, bottom: 4 });

    await fireEvent.press(upcoming);
    expect(onChange).toHaveBeenCalledWith("UPCOMING");
  });

  it("lets labels grow with the system text size, up to 200 %", async () => {
    const { getByText } = await render(
      <FluidSegmentedTab
        options={options}
        activeValue="PAST"
        onChange={jest.fn()}
      />,
    );
    const label = getByText("À venir");
    expect(label.props.allowFontScaling).not.toBe(false);
    expect(label.props.maxFontSizeMultiplier).toBe(SEGMENT_TEXT_MAX_SCALE);
    expect(SEGMENT_TEXT_MAX_SCALE).toBeGreaterThanOrEqual(2);
    // Android can shrink a fitting label down to 4pt with it (#1416).
    expect(label.props.adjustsFontSizeToFit).toBeUndefined();
  });
});

describe("getCapsuleHeight (#22)", () => {
  it("grows only when the enlarged label needs more room", () => {
    expect(getCapsuleHeight(1)).toBe(48);
    expect(getCapsuleHeight(1.3)).toBe(48);
    expect(getCapsuleHeight(2)).toBe(56);
    expect(getCapsuleHeight(3)).toBe(56);
  });
});

describe("getSegmentFontSize (#1416)", () => {
  const status = ["À venir", "En cours", "Passées"];

  it("keeps the normal size while the longest label fits", () => {
    expect(getSegmentFontSize(status, 110, 1)).toBe(16);
    expect(getSegmentFontSize(status, 0, 1)).toBe(16);
  });

  it("never draws a label under 11pt, whatever the system text size", () => {
    for (const fontScale of [1, 1.3, 2]) {
      const scale = Math.min(fontScale, SEGMENT_TEXT_MAX_SCALE);
      const long = getSegmentFontSize(["Organisation"], 70, fontScale);
      expect(long * scale).toBeCloseTo(11);
      const usual = getSegmentFontSize(status, 104, fontScale);
      expect(usual * scale).toBeGreaterThanOrEqual(16);
    }
  });
});
