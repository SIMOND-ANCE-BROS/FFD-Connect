import { renderHook } from "@testing-library/react-native";
import { useShortLandscape } from "../useShortLandscape";

const mockWindow = jest.fn();
jest.mock("react-native/Libraries/Utilities/useWindowDimensions", () => ({
  __esModule: true,
  default: () => mockWindow(),
}));

describe("useShortLandscape (#1427)", () => {
  it.each([
    ["phone held sideways", 892, 412, true],
    ["phone held upright", 412, 892, false],
    ["tablet held sideways", 1280, 800, false],
    ["small split-screen window, taller than wide", 360, 420, false],
  ])("%s", async (_name, width, height, expected) => {
    mockWindow.mockReturnValue({ width, height, scale: 2, fontScale: 1 });
    const { result } = await renderHook(() => useShortLandscape());
    expect(result.current).toBe(expected);
  });
});
