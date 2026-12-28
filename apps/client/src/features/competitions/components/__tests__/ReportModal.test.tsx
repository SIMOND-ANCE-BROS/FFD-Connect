import {
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react-native";
import React from "react";
import { Alert, Platform, StyleSheet } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useTheme, ThemeContextType } from "../../../../context/ThemeContext";
import { ReportService } from "../../services/ReportService";
import { ReportModal } from "../ReportModal";

jest.mock("../../services/ReportService", () => ({
  ReportService: {
    sendReport: jest.fn(),
  },
}));
jest.mock("../../../../context/ThemeContext");
const mockUseTheme = useTheme as jest.MockedFunction<typeof useTheme>;

describe("ReportModal", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockUseTheme.mockReturnValue({
      theme: {
        background: "#fff",
        surface: "#f7f7f7",
        text: "#111",
        textSecondary: "#666",
        border: "#e0e0e0",
        primary: "#004481",
      },
      isDark: false,
    } as unknown as ThemeContextType);
    jest.spyOn(Alert, "alert").mockImplementation(() => {});
  });

  it("stays clear of the Android system bars, in landscape too (#1416)", async () => {
    jest.replaceProperty(Platform, "OS", "android");
    jest
      .mocked(useSafeAreaInsets)
      .mockReturnValue({ top: 24, right: 48, bottom: 0, left: 0 });
    await render(<ReportModal visible onClose={jest.fn()} />);
    expect(
      StyleSheet.flatten(screen.getByTestId("report-sheet").props.style),
    ).toMatchObject({ paddingTop: 24, paddingRight: 48 });
    jest.restoreAllMocks();
    jest
      .mocked(useSafeAreaInsets)
      .mockReturnValue({ top: 0, right: 0, bottom: 0, left: 0 });
  });

  it("cannot be sent while the message is empty", async () => {
    const { getByTestId } = await render(
      <ReportModal visible onClose={jest.fn()} />,
    );
    await fireEvent.press(getByTestId("report-submit-button"));
    expect(ReportService.sendReport).not.toHaveBeenCalled();
  });

  it("never offers to attach a screenshot (#1390)", async () => {
    await render(<ReportModal visible onClose={jest.fn()} />);
    expect(screen.getByTestId("report-desc-input")).toBeTruthy();
    expect(screen.queryByText(/capture/i)).toBeNull();
  });

  it("submits report successfully and shows success screen", async () => {
    (ReportService.sendReport as jest.Mock).mockResolvedValueOnce(undefined);

    const onClose = jest.fn();
    const { getByText, findByTestId } = await render(
      <ReportModal visible onClose={onClose} />,
    );

    // Remplir les champs obligatoires
    const descInput = await findByTestId("report-desc-input");
    await fireEvent.changeText(descInput, "Description");

    await fireEvent.press(getByText("Envoyer"));

    await waitFor(() => {
      expect(ReportService.sendReport).toHaveBeenCalled();
    });

    // L’UI doit passer en mode succès
    await waitFor(() => {
      expect(getByText("Message envoyé")).toBeTruthy();
    });
  });

  it("shows error alert when ReportService.sendReport fails", async () => {
    (ReportService.sendReport as jest.Mock).mockRejectedValueOnce(
      new Error("Network error"),
    );

    const { getByText, findByTestId } = await render(
      <ReportModal visible onClose={jest.fn()} />,
    );

    const descInput = await findByTestId("report-desc-input");
    await fireEvent.changeText(descInput, "Description");

    await fireEvent.press(getByText("Envoyer"));

    await waitFor(() => {
      expect(ReportService.sendReport).toHaveBeenCalled();
    });

    await waitFor(() => {
      expect(Alert.alert).toHaveBeenCalledWith(
        "Erreur",
        expect.stringContaining("n'a pas pu être envoyé"),
      );
    });
  });

  it("submits suggestion (FEATURE) and shows success with correct message", async () => {
    (ReportService.sendReport as jest.Mock).mockResolvedValueOnce(undefined);

    const { getByText, findByTestId } = await render(
      <ReportModal visible onClose={jest.fn()} />,
    );

    await fireEvent.press(getByText("Une idée"));

    const descInput = await findByTestId("report-desc-input");
    await fireEvent.changeText(descInput, "Description");

    await fireEvent.press(getByText("Envoyer"));

    await waitFor(() => {
      expect(ReportService.sendReport).toHaveBeenCalledWith(
        expect.objectContaining({ type: "FEATURE" }),
      );
    });

    await waitFor(() => {
      expect(getByText("Merci pour votre idée.")).toBeTruthy();
    });
  });

  it("changes severity and module", async () => {
    const { getByText, findByTestId } = await render(
      <ReportModal visible onClose={jest.fn()} />,
    );

    // Default severity is MEDIUM (Gênant), change to LOW (Mineur)
    await fireEvent.press(getByText("Petit détail"));
    // Module selection - find a module option
    await fireEvent.press(getByText("Licence"));

    // Fill title/desc to enable sending
    const descInput = await findByTestId("report-desc-input");
    await fireEvent.changeText(descInput, "Details");

    await fireEvent.press(getByText("Envoyer"));

    await waitFor(() => {
      expect(ReportService.sendReport).toHaveBeenCalled();
    });
  });

  it("a11y (#386): the message field is announced by its question", async () => {
    await render(<ReportModal visible onClose={jest.fn()} />);

    expect(screen.getByLabelText("Que s'est-il passé ?").props.testID).toBe(
      "report-desc-input",
    );
  });

  it("asks how bad it is for a problem only", async () => {
    await render(
      <ReportModal visible initialType="FEATURE" onClose={jest.fn()} />,
    );
    expect(screen.queryByTestId("report-severity-high")).toBeNull();
    await fireEvent.press(screen.getByTestId("report-type-bug"));
    expect(screen.getByTestId("report-severity-high")).toBeTruthy();
  });

  it("says what is sent along with the message", async () => {
    await render(<ReportModal visible onClose={jest.fn()} />);
    expect(screen.getByText(/journal technique/)).toBeTruthy();
  });

  it("calls onClose when close button is pressed on success screen", async () => {
    (ReportService.sendReport as jest.Mock).mockResolvedValueOnce(undefined);

    const onClose = jest.fn();
    const { getByText, findByTestId } = await render(
      <ReportModal visible onClose={onClose} />,
    );

    const descInput = await findByTestId("report-desc-input");
    await fireEvent.changeText(descInput, "Description");

    await fireEvent.press(getByText("Envoyer"));

    await waitFor(() => {
      expect(getByText("Message envoyé")).toBeTruthy();
    });

    await fireEvent.press(getByText("Fermer"));

    expect(onClose).toHaveBeenCalled();
  });

  it("handles report submission error", async () => {
    (ReportService.sendReport as jest.Mock).mockRejectedValue(
      new Error("API Error"),
    );
    const alertSpy = jest.spyOn(Alert, "alert");

    await render(<ReportModal visible onClose={jest.fn()} />);

    // Explicitly click BUG (it is usually initial, but this ensures onPress is covered)
    await fireEvent.press(screen.getByTestId("report-type-bug"));

    await fireEvent.changeText(screen.getByTestId("report-desc-input"), "Desc");
    await fireEvent.press(screen.getByText("Envoyer"));

    await waitFor(() => {
      expect(alertSpy).toHaveBeenCalledWith(
        "Erreur",
        expect.stringContaining("n'a pas pu être envoyé"),
      );
    });
    alertSpy.mockRestore();
  });

  it("handles suggestion (FEATURE) mode", async () => {
    (ReportService.sendReport as jest.Mock).mockResolvedValue({
      success: true,
    });

    await render(<ReportModal visible onClose={jest.fn()} />);

    // Switch to FEATURE (Suggestion)
    await fireEvent.press(screen.getByTestId("report-type-feature"));

    await fireEvent.changeText(
      screen.getByTestId("report-desc-input"),
      "Cool feature",
    );

    await fireEvent.press(screen.getByTestId("report-submit-button"));

    await waitFor(() => {
      expect(ReportService.sendReport).toHaveBeenCalled();
    });
  });

  it("verifies HIGH severity is handled correctly", async () => {
    const { getByTestId, findByTestId } = await render(
      <ReportModal visible onClose={jest.fn()} />,
    );

    // Test HIGH
    await fireEvent.press(getByTestId("report-severity-high"));

    // Fill required to enable submit button or verify state
    await fireEvent.changeText(
      await findByTestId("report-desc-input"),
      "Blocker",
    );

    await fireEvent.press(getByTestId("report-submit-button"));

    await waitFor(() => {
      expect(ReportService.sendReport).toHaveBeenCalledWith(
        expect.objectContaining({ severity: "HIGH" }),
      );
    });
  });

  it("verifies LOW severity is handled correctly", async () => {
    const { getByTestId, findByTestId } = await render(
      <ReportModal visible onClose={jest.fn()} />,
    );

    // Test LOW
    await fireEvent.press(getByTestId("report-severity-low"));

    // Fill required
    await fireEvent.changeText(
      await findByTestId("report-desc-input"),
      "Notice",
    );

    await fireEvent.press(getByTestId("report-submit-button"));

    await waitFor(() => {
      expect(ReportService.sendReport).toHaveBeenCalledWith(
        expect.objectContaining({ severity: "LOW" }),
      );
    });
  });
});
