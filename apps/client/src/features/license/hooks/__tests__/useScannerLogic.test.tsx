import { act, renderHook, waitFor } from "@testing-library/react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { CanceledError } from "axios";
import { SessionChangedError } from "../../../../api/tokenStoreErrors";
import { clearTokens } from "../../../../api/tokenStore";
import { CheckinService } from "../../services/CheckinService";
import {
  checkInOffline,
  purgeExpiredCheckins,
  refreshCheckinList,
  refreshCheckinPolicy,
  refreshEntryQrKeys,
} from "../../services/offlineCheckin";
import { useCameraPermissions } from "expo-camera";
import { useScannerLogic } from "../useScannerLogic";

jest.mock("expo-camera", () => ({
  CameraView: () => null,
  useCameraPermissions: jest.fn(() => [
    { granted: true, canAskAgain: true, expires: "never", status: "granted" },
    jest.fn().mockResolvedValue({ granted: true, status: "granted" }),
  ]),
}));

jest.mock("../../services/offlineCheckin", () => ({
  checkInOffline: jest.fn(),
  refreshEntryQrKeys: jest.fn().mockResolvedValue(null),
  refreshCheckinList: jest.fn().mockResolvedValue(undefined),
  refreshCheckinPolicy: jest.fn().mockResolvedValue(null),
  purgeExpiredCheckins: jest.fn().mockResolvedValue(0),
}));

jest.mock("../../services/CheckinService", () => ({
  CheckinService: {
    checkIn: jest.fn(),
    getActiveCompetition: jest.fn(),
  },
}));

describe("useScannerLogic", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it("asks for the camera once, even when Android still allows asking (#1539)", async () => {
    const usePermissions = useCameraPermissions as jest.Mock;
    const granted = usePermissions.getMockImplementation();
    const request = jest.fn().mockResolvedValue({ granted: false });
    // Each answer of the system is a new object.
    usePermissions.mockImplementation(() => [
      { granted: false, canAskAgain: true, status: "denied" },
      request,
    ]);
    try {
      const { rerender } = await renderHook(() => useScannerLogic("comp-1"));
      await rerender(undefined);
      await rerender(undefined);
      expect(request).toHaveBeenCalledTimes(1);
    } finally {
      usePermissions.mockImplementation(granted);
    }
  });

  it("never prompts by itself after a refusal given through the button (#1539)", async () => {
    const usePermissions = useCameraPermissions as jest.Mock;
    const granted = usePermissions.getMockImplementation();
    const request = jest.fn().mockResolvedValue({ granted: false });
    // Android: blocked when the screen opens, asking allowed again once refused.
    let canAskAgain = false;
    usePermissions.mockImplementation(() => [
      { granted: false, canAskAgain, status: "denied" },
      request,
    ]);
    try {
      const { rerender } = await renderHook(() => useScannerLogic("comp-1"));
      canAskAgain = true;
      await rerender(undefined);
      expect(request).not.toHaveBeenCalled();
    } finally {
      usePermissions.mockImplementation(granted);
    }
  });

  it("caches the competition's check-in policy when it opens (#668)", async () => {
    await renderHook(() => useScannerLogic("comp-1"));
    await waitFor(() =>
      expect(refreshCheckinPolicy).toHaveBeenCalledWith("comp-1"),
    );
  });

  describe("opened without a competition (#668)", () => {
    const getActive = CheckinService.getActiveCompetition as jest.Mock;
    const scan = async (
      result: Awaited<
        ReturnType<typeof renderHook<ReturnType<typeof useScannerLogic>, void>>
      >["result"],
    ) =>
      act(async () => {
        await result.current.actions.handleBarcodeScanned({
          data: "qr-1",
        } as never);
      });

    beforeEach(async () => {
      await AsyncStorage.clear();
      (CheckinService.checkIn as jest.Mock).mockResolvedValue({
        user: { firstName: "Test", lastName: "User" },
        registrations: [],
      });
    });

    it("keeps today's competition for a scanner reopened without network", async () => {
      getActive.mockResolvedValueOnce({ id: "comp-9", title: "Comp" });
      const online = await renderHook(() => useScannerLogic());
      await waitFor(() =>
        expect(refreshCheckinPolicy).toHaveBeenCalledWith("comp-9"),
      );
      await online.unmount();

      getActive.mockRejectedValueOnce(new Error("Network Error"));
      const { result } = await renderHook(() => useScannerLogic());
      await waitFor(() =>
        expect(refreshCheckinPolicy).toHaveBeenCalledTimes(2),
      );
      await scan(result);

      expect(result.current.state.error).toBeNull();
      expect(CheckinService.checkIn).toHaveBeenCalledWith("comp-9", "qr-1");
    });

    it("says the network is missing, not that there is no competition, then retries", async () => {
      getActive.mockRejectedValueOnce(new Error("Network Error"));
      const { result } = await renderHook(() => useScannerLogic());
      await waitFor(() =>
        expect(result.current.state.error).toMatch(/sans réseau/),
      );

      getActive.mockResolvedValueOnce({ id: "comp-9", title: "Comp" });
      await act(async () => result.current.actions.resetScan());
      await waitFor(() =>
        expect(refreshCheckinPolicy).toHaveBeenCalledWith("comp-9"),
      );
      expect(result.current.state.error).toBeNull();
    });

    it("says so when the server has no competition today", async () => {
      getActive.mockResolvedValueOnce(null);
      const { result } = await renderHook(() => useScannerLogic());
      await waitFor(() =>
        expect(result.current.state.error).toBe(
          "Aucune compétition active aujourd'hui.",
        ),
      );
    });
  });

  it("toggles torch state", async () => {
    const { result } = await renderHook(() => useScannerLogic("comp-1"));
    expect(result.current.state.torch).toBe("off");

    await act(() => {
      result.current.actions.toggleTorch();
    });

    expect(result.current.state.torch).toBe("on");
  });

  it("checks in when code is scanned", async () => {
    (CheckinService.getActiveCompetition as jest.Mock).mockResolvedValue({
      id: "comp-1",
      title: "Comp",
    });
    (CheckinService.checkIn as jest.Mock).mockResolvedValue({
      user: { firstName: "Test", lastName: "User" },
      registrations: [{ event: "Event", status: "SUCCESS", bibNumber: 1 }],
    });

    const { result } = await renderHook(() => useScannerLogic("comp-1"));

    await waitFor(() => {
      expect(result.current.state.error).toBeNull();
    });

    await act(async () => {
      void result.current.actions.handleBarcodeScanned({
        data: "qr-1",
      } as never);
    });

    await waitFor(() => {
      expect(result.current.state.result).toBeTruthy();
    });

    expect(CheckinService.checkIn).toHaveBeenCalledWith("comp-1", "qr-1");
  });

  it("handles simulation", async () => {
    jest.useFakeTimers();
    const { result } = await renderHook(() => useScannerLogic("comp-1"));

    await act(() => {
      result.current.actions.simulateScan(true);
    });

    expect(result.current.state.isLoading).toBe(true);

    await act(async () => {
      jest.advanceTimersByTime(1500);
    });

    expect(result.current.state.result).toBeTruthy();
    expect(result.current.state.isLoading).toBe(false);

    await act(() => {
      result.current.actions.resetScan();
    });

    expect(result.current.state.result).toBeNull();
    expect(result.current.state.isActive).toBe(true);

    jest.useRealTimers();
  });

  it("handles simulation error", async () => {
    jest.useFakeTimers();
    const { result } = await renderHook(() => useScannerLogic("comp-1"));

    await act(() => {
      result.current.actions.simulateScan(false);
    });

    await act(async () => {
      jest.advanceTimersByTime(1500);
    });

    expect(result.current.state.error).toBe(
      "Utilisateur non inscrit ou droits non payés",
    );
    expect(result.current.state.isLoading).toBe(false);

    jest.useRealTimers();
  });

  it("affiche le message métier du backend en cas d'erreur de check-in", async () => {
    (CheckinService.getActiveCompetition as jest.Mock).mockResolvedValue({
      id: "comp-1",
      title: "Comp",
    });
    // Erreur axios (404) avec message métier → on affiche ce message, pas
    // « Request failed with status code 404 ».
    (CheckinService.checkIn as jest.Mock).mockRejectedValue({
      isAxiosError: true,
      response: {
        data: { message: "Utilisateur introuvable avec ce QR Code" },
      },
      message: "Request failed with status code 404",
    });

    const { result } = await renderHook(() => useScannerLogic("comp-1"));
    await waitFor(() => expect(result.current.state.error).toBeNull());

    await act(async () => {
      void result.current.actions.handleBarcodeScanned({
        data: "qr-x",
      } as never);
    });

    await waitFor(() => {
      expect(result.current.state.error).toBe(
        "Utilisateur introuvable avec ce QR Code",
      );
    });
  });

  it("shows nothing when the identity changes while the scan is queued (#902)", async () => {
    (CheckinService.checkIn as jest.Mock).mockRejectedValue(
      Object.assign(new Error("Network Error"), { isAxiosError: true }),
    );
    (checkInOffline as jest.Mock).mockRejectedValue(new SessionChangedError());
    const { result } = await renderHook(() => useScannerLogic("comp-1"));

    await act(async () => {
      await result.current.actions.handleBarcodeScanned({
        data: "qr-v3",
      } as never);
    });

    expect(checkInOffline).toHaveBeenCalledTimes(1);
    expect(result.current.state.offlineResult).toBeNull();
    expect(result.current.state.error).toBeNull();
  });

  it.each([
    ["a request cancelled by the session guard", false],
    ["a network error after an identity change", true],
  ])(
    "never falls back to the offline queue on %s (#902)",
    async (_label, changesIdentity) => {
      (CheckinService.checkIn as jest.Mock).mockImplementation(async () => {
        if (changesIdentity) {
          await clearTokens(); // logout, or either end of a support access
          throw Object.assign(new Error("Network Error"), {
            isAxiosError: true,
          });
        }
        throw new CanceledError("Identity changed since the request was sent");
      });
      const { result } = await renderHook(() => useScannerLogic("comp-1"));

      await act(async () => {
        await result.current.actions.handleBarcodeScanned({
          data: "qr-v3",
        } as never);
      });

      expect(checkInOffline).not.toHaveBeenCalled();
      expect(result.current.state.offlineResult).toBeNull();
    },
  );

  it("verifies the QR offline and queues the check-in without network (#24)", async () => {
    const offline = {
      status: "VALID",
      holderName: "DUPONT Jean",
      licenseNumber: "FFD-1",
      queued: true,
    };
    (checkInOffline as jest.Mock).mockResolvedValue(offline);
    // No HTTP answer at all: axios network error.
    (CheckinService.checkIn as jest.Mock).mockRejectedValue({
      isAxiosError: true,
      message: "Network Error",
    });

    const { result } = await renderHook(() => useScannerLogic("comp-1"));
    expect(refreshEntryQrKeys).toHaveBeenCalled();
    expect(purgeExpiredCheckins).toHaveBeenCalled();

    await act(async () => {
      void result.current.actions.handleBarcodeScanned({
        data: "qr-v3",
      } as never);
    });

    await waitFor(() => {
      expect(result.current.state.offlineResult).toEqual(offline);
    });
    expect(result.current.state.error).toBeNull();
    expect(checkInOffline).toHaveBeenCalledWith({
      qrData: "qr-v3",
      endpoint: "POST /competitions/comp-1/checkin",
      competitionId: "comp-1",
      // The identity the scan started under (#902).
      sessionGeneration: expect.any(Number),
    });

    await act(() => {
      result.current.actions.resetScan();
    });
    expect(result.current.state.offlineResult).toBeNull();
  });

  it("handles missing competition", async () => {
    (CheckinService.getActiveCompetition as jest.Mock).mockResolvedValue(null);

    const { result } = await renderHook(() => useScannerLogic());

    await waitFor(() => {
      expect(result.current.state.error).toBe(
        "Aucune compétition active aujourd'hui.",
      );
    });

    await act(async () => {
      void result.current.actions.handleBarcodeScanned({
        data: "qr-1",
      } as never);
    });

    expect(CheckinService.checkIn).not.toHaveBeenCalled();
  });
});
