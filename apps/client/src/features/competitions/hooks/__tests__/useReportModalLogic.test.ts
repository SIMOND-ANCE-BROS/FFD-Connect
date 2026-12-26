import { act, renderHook } from "@testing-library/react-native";
import * as ImagePicker from "expo-image-picker";
import { Alert } from "react-native";
import { ReportService } from "../../services/ReportService";
import { reportTitle, useReportModalLogic } from "../useReportModalLogic";

jest.mock("../../services/ReportService", () => ({
  ReportService: {
    sendReport: jest.fn(),
  },
}));

jest.mock("expo-image-picker", () => ({
  requestMediaLibraryPermissionsAsync: jest.fn(),
  launchImageLibraryAsync: jest.fn(),
  MediaTypeOptions: { Images: "images" },
}));

describe("useReportModalLogic", () => {
  const mockOnClose = jest.fn();

  beforeEach(() => {
    jest.clearAllMocks();
    jest.spyOn(Alert, "alert").mockImplementation(() => {});
  });

  it("initializes with default state", async () => {
    const { result } = await renderHook(() =>
      useReportModalLogic({
        visible: true,
        initialType: "BUG",
        onClose: mockOnClose,
      }),
    );

    expect(result.current.state.type).toBe("BUG");
    // Nothing optional is answered for the user.
    expect(result.current.state.severity).toBeNull();
    expect(result.current.state.module).toBeNull();
    expect(result.current.state.isSubmitting).toBe(false);
  });

  it("handles image selection", async () => {
    (
      ImagePicker.requestMediaLibraryPermissionsAsync as jest.Mock
    ).mockResolvedValue({ status: "granted" });
    (ImagePicker.launchImageLibraryAsync as jest.Mock).mockResolvedValue({
      canceled: false,
      assets: [
        { uri: "test-uri", fileName: "test.jpg", mimeType: "image/jpeg" },
      ],
    });

    const { result } = await renderHook(() =>
      useReportModalLogic({
        visible: true,
        initialType: "BUG",
        onClose: mockOnClose,
      }),
    );

    await act(async () => {
      await result.current.actions.handlePickImage();
    });

    // The compressed JPEG copy (#25) is what gets attached to the report.
    expect(result.current.state.image).toMatchObject({
      uri: "test-uri-compressed.jpg",
      fileName: "test.jpg",
      mimeType: "image/jpeg",
    });
  });

  it("shows error if image permission is denied", async () => {
    (
      ImagePicker.requestMediaLibraryPermissionsAsync as jest.Mock
    ).mockResolvedValue({ status: "denied" });

    const { result } = await renderHook(() =>
      useReportModalLogic({
        visible: true,
        initialType: "BUG",
        onClose: mockOnClose,
      }),
    );

    await act(async () => {
      await result.current.actions.handlePickImage();
    });

    expect(Alert.alert).toHaveBeenCalledWith(
      "Permission requise",
      expect.any(String),
    );
  });

  it("sends nothing while the message is empty", async () => {
    const { result } = await renderHook(() =>
      useReportModalLogic({
        visible: true,
        initialType: "BUG",
        onClose: mockOnClose,
      }),
    );
    await act(() => result.current.actions.setDescription("   "));
    expect(result.current.state.canSubmit).toBe(false);
    await act(async () => {
      await result.current.actions.handleSubmit();
    });
    expect(ReportService.sendReport).not.toHaveBeenCalled();
  });

  it("submits report successfully", async () => {
    (ReportService.sendReport as jest.Mock).mockResolvedValue(undefined);

    const { result } = await renderHook(() =>
      useReportModalLogic({
        visible: true,
        initialType: "BUG",
        onClose: mockOnClose,
      }),
    );

    await act(() => {
      result.current.actions.setDescription("Bug description");
    });

    await act(async () => {
      await result.current.actions.handleSubmit();
    });

    expect(result.current.state.isSuccess).toBe(true);
    expect(ReportService.sendReport).toHaveBeenCalledWith(
      expect.objectContaining({
        title: "Bug description",
        description: "Bug description",
        // Plus de "0.0.1" en dur : version + build, variante, SHA, OTA.
        appVersion: expect.stringMatching(/^1\.0\.0 \(85\) · /),
      }),
    );
  });

  it("handles submission failure", async () => {
    (ReportService.sendReport as jest.Mock).mockRejectedValue(
      new Error("Failed"),
    );

    const { result } = await renderHook(() =>
      useReportModalLogic({
        visible: true,
        initialType: "BUG",
        onClose: mockOnClose,
      }),
    );

    await act(() => {
      result.current.actions.setDescription("Bug description");
    });

    await act(async () => {
      await result.current.actions.handleSubmit();
    });

    expect(result.current.state.isSuccess).toBe(false);
    expect(Alert.alert).toHaveBeenCalledWith("Erreur", expect.any(String));
  });

  it("keeps the draft when closed, clears it once sent", async () => {
    (ReportService.sendReport as jest.Mock).mockResolvedValue(undefined);
    const { result } = await renderHook(() =>
      useReportModalLogic({
        visible: true,
        initialType: "BUG",
        onClose: mockOnClose,
      }),
    );
    await act(() => result.current.actions.setDescription("Draft"));
    await act(() => result.current.actions.handleClose());
    expect(mockOnClose).toHaveBeenCalledTimes(1);
    expect(result.current.state.description).toBe("Draft");

    await act(async () => {
      await result.current.actions.handleSubmit();
    });
    await act(() => result.current.actions.handleClose());
    expect(result.current.state.description).toBe("");
    expect(result.current.state.isSuccess).toBe(false);
  });

  it("follows the button that opened the form", async () => {
    const { result, rerender } = await renderHook(
      (props: { visible: boolean; initialType: "BUG" | "FEATURE" }) =>
        useReportModalLogic({ ...props, onClose: mockOnClose }),
      { initialProps: { visible: false, initialType: "BUG" } },
    );
    await rerender({ visible: true, initialType: "FEATURE" });
    expect(result.current.state.type).toBe("FEATURE");
  });

  it("titles a report with its first line, cut on a word", () => {
    expect(reportTitle("  Écran noir\nDepuis ce matin ")).toBe("Écran noir");
    const title = reportTitle("mot ".repeat(60));
    expect(title.length).toBeLessThanOrEqual(81);
    expect(title.endsWith("mot…")).toBe(true);
  });

  it("setDescription updates description state", async () => {
    const { result } = await renderHook(() =>
      useReportModalLogic({
        visible: true,
        initialType: "BUG",
        onClose: mockOnClose,
      }),
    );

    await act(() => {
      result.current.actions.setDescription("My description");
    });

    expect(result.current.state.description).toBe("My description");
  });

  it("setSeverity updates severity state", async () => {
    const { result } = await renderHook(() =>
      useReportModalLogic({
        visible: true,
        initialType: "BUG",
        onClose: mockOnClose,
      }),
    );

    await act(() => {
      result.current.actions.setSeverity("HIGH");
    });

    expect(result.current.state.severity).toBe("HIGH");
  });

  it("setType updates type state", async () => {
    const { result } = await renderHook(() =>
      useReportModalLogic({
        visible: true,
        initialType: "BUG",
        onClose: mockOnClose,
      }),
    );

    await act(() => {
      result.current.actions.setType("FEATURE");
    });

    expect(result.current.state.type).toBe("FEATURE");
  });

  it("handleRemoveImage clears the image", async () => {
    (
      ImagePicker.requestMediaLibraryPermissionsAsync as jest.Mock
    ).mockResolvedValue({ status: "granted" });
    (ImagePicker.launchImageLibraryAsync as jest.Mock).mockResolvedValue({
      canceled: false,
      assets: [
        { uri: "file://img.jpg", fileName: "img.jpg", mimeType: "image/jpeg" },
      ],
    });

    const { result } = await renderHook(() =>
      useReportModalLogic({
        visible: true,
        initialType: "BUG",
        onClose: mockOnClose,
      }),
    );

    await act(async () => {
      await result.current.actions.handlePickImage();
    });

    expect(result.current.state.image).not.toBeNull();

    await act(() => {
      result.current.actions.handleRemoveImage();
    });

    expect(result.current.state.image).toBeNull();
  });
});
