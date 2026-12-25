import * as Sentry from "@sentry/react-native";
import { fireEvent, render, waitFor } from "@testing-library/react-native";
import React from "react";
import { Alert, StyleSheet, type TextStyle } from "react-native";
import { meetsWcagAA } from "../../utils/contrast";
import { ReportService } from "../../features/competitions/services/ReportService";
import { ErrorBoundary } from "../ErrorBoundary";

jest.mock("../../features/competitions/services/ReportService", () => ({
  ReportService: {
    sendReport: jest.fn(),
  },
}));

describe("ErrorBoundary", () => {
  const consoleErrorSpy = jest
    .spyOn(console, "error")
    .mockImplementation(() => {});

  afterAll(() => {
    consoleErrorSpy.mockRestore();
  });

  it("renders fallback UI when a child throws", async () => {
    const Thrower = () => {
      throw new Error("Boom");
    };

    const { getByText } = await render(
      <ErrorBoundary>
        <Thrower />
      </ErrorBoundary>,
    );

    expect(getByText("Oups !")).toBeTruthy();
    expect(getByText("Une erreur est survenue.")).toBeTruthy();
  });

  it("keeps both buttons readable (WCAG AA, #22)", async () => {
    const Thrower = () => {
      throw new Error("Boom");
    };
    const { getByText, getAllByRole } = await render(
      <ErrorBoundary>
        <Thrower />
      </ErrorBoundary>,
    );
    const color = (label: string) =>
      (StyleSheet.flatten(getByText(label).props.style) as TextStyle)
        .color as string;
    const [report] = getAllByRole("button");
    const fill = StyleSheet.flatten(report.props.style)
      .backgroundColor as string;

    expect(color("Signaler au développeur")).toBe("white");
    expect(meetsWcagAA("#ffffff", fill)).toBe(true);
    expect(meetsWcagAA(color("Réessayer"), "#ffffff")).toBe(true);
  });

  it("captures the crash to Sentry exactly once, with the component stack (#589)", async () => {
    (Sentry.captureException as jest.Mock).mockClear();
    const crash = new Error("Once");
    const Thrower = () => {
      throw crash;
    };

    await render(
      <ErrorBoundary>
        <Thrower />
      </ErrorBoundary>,
    );

    const calls = (Sentry.captureException as jest.Mock).mock.calls.filter(
      ([e]) => e === crash,
    );
    expect(calls).toHaveLength(1);
    expect(calls[0][1]).toEqual(
      expect.objectContaining({
        extra: expect.objectContaining({
          data: { componentStack: expect.any(String) },
        }),
      }),
    );
  });

  it("sends report when user taps report button", async () => {
    jest.spyOn(Alert, "alert").mockImplementation(() => {});
    const Thrower = () => {
      throw new Error("Crash");
    };

    const { getByText } = await render(
      <ErrorBoundary>
        <Thrower />
      </ErrorBoundary>,
    );

    await fireEvent.press(getByText("Signaler au développeur"));

    await waitFor(() => {
      expect(ReportService.sendReport).toHaveBeenCalled();
      expect(Alert.alert).toHaveBeenCalled();
    });
  });

  it("says when the report could not be sent (#1245)", async () => {
    const alert = jest.spyOn(Alert, "alert").mockImplementation(() => {});
    alert.mockClear();
    (ReportService.sendReport as jest.Mock).mockRejectedValueOnce(
      new Error("Network Error"),
    );
    const Thrower = () => {
      throw new Error("Crash");
    };
    const { getByText } = await render(
      <ErrorBoundary>
        <Thrower />
      </ErrorBoundary>,
    );

    await fireEvent.press(getByText("Signaler au développeur"));

    await waitFor(() => {
      expect(alert).toHaveBeenCalledWith("Erreur", expect.any(String));
    });
    expect(alert).toHaveBeenCalledTimes(1);
  });
});
