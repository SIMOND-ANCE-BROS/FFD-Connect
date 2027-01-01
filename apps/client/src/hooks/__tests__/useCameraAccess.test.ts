import { act, renderHook } from "@testing-library/react-native";
import { useCameraPermissions } from "expo-camera";
import { AppState, Linking, Platform } from "react-native";
import { useCameraAccess } from "../useCameraAccess";

jest.mock("expo-camera", () => ({ useCameraPermissions: jest.fn() }));

const refused = (canAskAgain: boolean) => ({ granted: false, canAskAgain });

describe("useCameraAccess (#1539)", () => {
  const request = jest.fn();
  const refresh = jest.fn().mockResolvedValue(refused(false));
  let openSettings: jest.SpyInstance;
  let now: jest.SpyInstance;

  beforeEach(() => {
    jest.clearAllMocks();
    openSettings = jest.spyOn(Linking, "openSettings").mockResolvedValue();
    now = jest.spyOn(Date, "now");
  });
  afterEach(() => jest.restoreAllMocks());

  const press = async (
    os: "ios" | "android",
    permission: object,
    answer: object = refused(false),
    answerMs = 0,
  ) => {
    jest.replaceProperty(Platform, "OS", os);
    (useCameraPermissions as jest.Mock).mockReturnValue([
      permission,
      request,
      refresh,
    ]);
    const { result } = await renderHook(() => useCameraAccess());
    let time = 1_000;
    now.mockImplementation(() => time);
    request.mockImplementation(() => {
      time += answerMs;
      return Promise.resolve(answer);
    });
    await act(async () => result.current.allowCamera());
  };

  it("shows the prompt while the system accepts it", async () => {
    await press("ios", refused(true));
    expect(request).toHaveBeenCalledTimes(1);
    expect(openSettings).not.toHaveBeenCalled();
  });

  it("opens the settings on iPhone after a refusal", async () => {
    await press("ios", refused(false));
    expect(request).not.toHaveBeenCalled();
    expect(openSettings).toHaveBeenCalledTimes(1);
  });

  it("asks again on Android when the prompt was only closed", async () => {
    await press("android", refused(false), { granted: true }, 2_000);
    expect(request).toHaveBeenCalledTimes(1);
    expect(openSettings).not.toHaveBeenCalled();
  });

  it("does not push to the settings someone who just refused", async () => {
    await press("android", refused(false), refused(false), 2_000);
    expect(openSettings).not.toHaveBeenCalled();
  });

  it("opens the settings on Android when no prompt was shown", async () => {
    await press("android", refused(false), refused(false), 20);
    expect(openSettings).toHaveBeenCalledTimes(1);
  });

  it("reads the permission again when the app comes back", async () => {
    const listen = jest.spyOn(AppState, "addEventListener");
    await press("ios", refused(false));
    const onChange = listen.mock.calls.find(([type]) => type === "change")![1];
    onChange("background");
    expect(refresh).not.toHaveBeenCalled();
    onChange("active");
    expect(refresh).toHaveBeenCalledTimes(1);
  });
});
