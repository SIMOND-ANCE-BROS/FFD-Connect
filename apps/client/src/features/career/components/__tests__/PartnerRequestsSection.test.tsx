import { act, fireEvent, render, waitFor } from "@testing-library/react-native";
import React from "react";
import { Alert, type AlertButton } from "react-native";
import type { AppTheme } from "../../../../context/ThemeContext";
import type { MyPartnerRequestsDto } from "../../../../services/api/partner-request-api";
import { PartnerRequestApiError } from "../../../../services/api/partner-request-api";
import { ERROR_MESSAGES } from "../../../../constants/errorMessages";
import { announce } from "../../../../utils/announce";
import { PARTNER_REQUEST_FORM_COPY } from "../PartnerRequestModal";
import {
  PARTNER_REQUESTS_COPY,
  PartnerRequestsSection,
} from "../PartnerRequestsSection";

// AppText / AppButton read the theme from the context.
jest.mock("../../../../context/ThemeContext", () => ({
  useTheme: () => ({
    theme: {
      surface: "#fff",
      background: "#fafafa",
      text: "#111",
      textSecondary: "#666",
      border: "#ddd",
      primary: "#004481",
    },
    isDark: false,
  }),
}));
jest.mock("../../../../api/client", () => ({}));
jest.mock("../../../../utils/announce", () => ({ announce: jest.fn() }));
jest.mock("../../../../api/generated", () => ({}));

const theme = {
  surface: "#fff",
  text: "#111",
  textSecondary: "#666",
  border: "#ddd",
  primary: "#004481",
  dangerText: "#b00",
  mutedFill: "#eee",
  onMuted: "#333",
} as unknown as AppTheme;

const EMPTY: MyPartnerRequestsDto = { sent: [], received: [] };

const sentRequest = (
  overrides: Partial<MyPartnerRequestsDto["sent"][number]> = {},
) => ({
  id: "s1",
  partnerLicenseNumber: "FFD-2",
  status: "PENDING_PARTNER" as const,
  createdAt: "2026-12-01T10:00:00.000Z",
  partner: null,
  ...overrides,
});

const received = {
  id: "r1",
  status: "PENDING_PARTNER" as const,
  createdAt: "2026-12-01T10:00:00.000Z",
  requester: { firstName: "Léa", lastName: "Martin" },
  requesterClubName: "Danse Club",
};

/** Presses the Alert button with this text. */
const pressAlertButton = (spy: jest.SpyInstance, text: string) => {
  const buttons = spy.mock.calls.at(-1)?.[2] as AlertButton[];
  buttons.find((b) => b.text === text)?.onPress?.();
};

const renderSection = (
  requests: MyPartnerRequestsDto = EMPTY,
  overrides: Partial<React.ComponentProps<typeof PartnerRequestsSection>> = {},
) => {
  const props = {
    theme,
    requests,
    busyId: null,
    loadError: false,
    onRetry: jest.fn(),
    onCreate: jest.fn(),
    onRespond: jest
      .fn()
      .mockResolvedValue({ id: "r1", status: "PENDING_CLUB" as const }),
    onCancel: jest.fn().mockResolvedValue({}),
    ...overrides,
  };
  return { props, view: render(<PartnerRequestsSection {...props} />) };
};

describe("PartnerRequestsSection (#875)", () => {
  let alertSpy: jest.SpyInstance;

  beforeEach(() => {
    jest.clearAllMocks();
    alertSpy = jest.spyOn(Alert, "alert").mockImplementation(() => {});
  });

  describe("request form", () => {
    it("sends the typed number and shows only « Demande envoyée » and that number", async () => {
      const onCreate = jest.fn().mockResolvedValue({
        id: "s9",
        partnerLicenseNumber: "FFD-77",
        status: "PENDING_PARTNER",
        createdAt: "2026-12-01T10:00:00.000Z",
      });
      const { view } = renderSection(EMPTY, { onCreate });
      const { getByTestId, getByText, queryByTestId } = await view;

      await fireEvent.press(getByTestId("partner-request-open"));
      expect(getByText(PARTNER_REQUEST_FORM_COPY.EXPLANATION)).toBeTruthy();
      // The only hint for an adult whose partner is a minor (#875): the
      // answer itself never says so.
      expect(
        getByText(/demandez à votre club de déclarer le couple/),
      ).toBeTruthy();
      await fireEvent.changeText(
        getByTestId("partner-request-license-input"),
        "  FFD-77 ",
      );
      await fireEvent.press(getByTestId("partner-request-submit"));

      await waitFor(() =>
        expect(getByText(PARTNER_REQUEST_FORM_COPY.SENT_TITLE)).toBeTruthy(),
      );
      expect(
        getByText(/adressez-vous à votre club, qui déclare le couple/),
      ).toBeTruthy();
      expect(onCreate).toHaveBeenCalledWith("FFD-77");
      expect(
        getByTestId("partner-request-sent-number").props.children,
      ).toContain("FFD-77");
      expect(queryByTestId("partner-request-license-input")).toBeNull();
    });

    it("sends once when the button and the keyboard fire in the same frame", async () => {
      let resolve: (value: unknown) => void = () => {};
      const onCreate = jest.fn(
        () =>
          new Promise((r) => {
            resolve = r;
          }),
      );
      const { view } = renderSection(EMPTY, { onCreate });
      const { getByTestId, getByText } = await view;

      await fireEvent.press(getByTestId("partner-request-open"));
      await fireEvent.changeText(
        getByTestId("partner-request-license-input"),
        "FFD-77",
      );
      const input = getByTestId("partner-request-license-input");
      // Same render, no re-render in between: only a ref can block the 2nd.
      await act(async () => {
        input.props.onSubmitEditing();
        input.props.onSubmitEditing();
      });
      expect(onCreate).toHaveBeenCalledTimes(1);

      await act(async () => {
        resolve({
          id: "s9",
          partnerLicenseNumber: "FFD-77",
          status: "PENDING_PARTNER",
          createdAt: "2026-12-01T10:00:00.000Z",
        });
      });
      await waitFor(() =>
        expect(getByText(PARTNER_REQUEST_FORM_COPY.SENT_TITLE)).toBeTruthy(),
      );
    });

    it("lets the dancer send again once a failed send has settled", async () => {
      const onCreate = jest
        .fn()
        .mockRejectedValueOnce(new Error("Erreur réseau"))
        .mockResolvedValueOnce({
          id: "s9",
          partnerLicenseNumber: "FFD-77",
          status: "PENDING_PARTNER",
          createdAt: "2026-12-01T10:00:00.000Z",
        });
      const { view } = renderSection(EMPTY, { onCreate });
      const { getByTestId, getByText } = await view;

      await fireEvent.press(getByTestId("partner-request-open"));
      await fireEvent.changeText(
        getByTestId("partner-request-license-input"),
        "FFD-77",
      );
      await fireEvent.press(getByTestId("partner-request-submit"));
      await waitFor(() =>
        expect(getByTestId("partner-request-error")).toBeTruthy(),
      );
      await fireEvent.press(getByTestId("partner-request-submit"));

      await waitFor(() =>
        expect(getByText(PARTNER_REQUEST_FORM_COPY.SENT_TITLE)).toBeTruthy(),
      );
      expect(onCreate).toHaveBeenCalledTimes(2);
    });

    it("does not send an empty number", async () => {
      const { view, props } = renderSection();
      const { getByTestId } = await view;

      await fireEvent.press(getByTestId("partner-request-open"));
      await fireEvent.changeText(
        getByTestId("partner-request-license-input"),
        "   ",
      );
      await fireEvent.press(getByTestId("partner-request-submit"));

      expect(props.onCreate).not.toHaveBeenCalled();
    });

    it("shows the server's message when the request is refused", async () => {
      const onCreate = jest
        .fn()
        .mockRejectedValue(
          new PartnerRequestApiError(
            "Vous ne pouvez pas former un couple avec vous-même.",
            400,
          ),
        );
      const { view } = renderSection(EMPTY, { onCreate });
      const { getByTestId, queryByText } = await view;

      await fireEvent.press(getByTestId("partner-request-open"));
      await fireEvent.changeText(
        getByTestId("partner-request-license-input"),
        "FFD-1",
      );
      await fireEvent.press(getByTestId("partner-request-submit"));

      await waitFor(() =>
        expect(getByTestId("partner-request-error").props.children).toBe(
          "Vous ne pouvez pas former un couple avec vous-même.",
        ),
      );
      expect(queryByText(PARTNER_REQUEST_FORM_COPY.SENT_TITLE)).toBeNull();
    });
  });

  describe("sent requests", () => {
    it("shows the typed number, never a name, until the partner accepts", async () => {
      const { view } = renderSection({ sent: [sentRequest()], received: [] });
      const { getByText } = await view;

      expect(getByText("Licence FFD-2")).toBeTruthy();
      expect(getByText("Demande envoyée")).toBeTruthy();
    });

    it("shows the partner's name once the API gives it", async () => {
      const { view } = renderSection({
        sent: [
          sentRequest({
            status: "PENDING_CLUB",
            partner: { firstName: "Tom", lastName: "Durand" },
          }),
        ],
        received: [],
      });
      const { getByText } = await view;

      expect(getByText("Tom Durand")).toBeTruthy();
      expect(getByText("En attente du club")).toBeTruthy();
      expect(getByText("Licence FFD-2")).toBeTruthy();
    });

    it("hides cancelled and accepted requests, keeps refused ones without cancel", async () => {
      const { view } = renderSection({
        sent: [
          sentRequest({ id: "a", status: "CANCELLED" }),
          sentRequest({ id: "b", status: "ACCEPTED" }),
          sentRequest({ id: "c", status: "DECLINED_BY_PARTNER" }),
        ],
        received: [],
      });
      const { queryByTestId, getByText, queryByText } = await view;

      expect(queryByTestId("sent-a")).toBeNull();
      expect(queryByTestId("sent-b")).toBeNull();
      expect(getByText("Refusée par le partenaire")).toBeTruthy();
      expect(queryByText("Annuler la demande")).toBeNull();
    });

    it("cancels a pending request after confirmation", async () => {
      const { view, props } = renderSection({
        sent: [sentRequest()],
        received: [],
      });
      const { getByText } = await view;

      await fireEvent.press(getByText("Annuler la demande"));
      expect(props.onCancel).not.toHaveBeenCalled();
      pressAlertButton(alertSpy, "Annuler la demande");

      expect(props.onCancel).toHaveBeenCalledWith("s1");
    });
  });

  describe("received requests", () => {
    it("names the requester and their club", async () => {
      const { view } = renderSection({ sent: [], received: [received] });
      const { getByText } = await view;

      expect(
        getByText(
          "Léa Martin (Danse Club) souhaite former un couple avec vous",
        ),
      ).toBeTruthy();
    });

    it("accepts without confirmation and says so", async () => {
      const { view, props } = renderSection({ sent: [], received: [received] });
      const { getByText } = await view;

      await fireEvent.press(getByText("Accepter"));

      expect(props.onRespond).toHaveBeenCalledWith({
        id: "r1",
        accepted: true,
      });
      await waitFor(() =>
        expect(announce).toHaveBeenCalledWith("Demande acceptée"),
      );
      expect(alertSpy).not.toHaveBeenCalled();
    });

    it("says the request is no longer current when the server closed it", async () => {
      const onRespond = jest
        .fn()
        .mockResolvedValue({ id: "r1", status: "CANCELLED" });
      const { view } = renderSection(
        { sent: [], received: [received] },
        { onRespond },
      );
      const { getByText } = await view;

      await fireEvent.press(getByText("Accepter"));

      await waitFor(() =>
        expect(alertSpy).toHaveBeenCalledWith(
          PARTNER_REQUESTS_COPY.NO_LONGER_CURRENT_TITLE,
          "Cette demande n'est plus d'actualité.",
        ),
      );
      expect(announce).not.toHaveBeenCalledWith("Demande acceptée");
    });

    it("falls back to the generic message when the error has none", async () => {
      const onRespond = jest.fn().mockRejectedValue("boom");
      const { view } = renderSection(
        { sent: [], received: [received] },
        { onRespond },
      );
      const { getByText } = await view;

      await fireEvent.press(getByText("Accepter"));

      await waitFor(() =>
        expect(alertSpy).toHaveBeenCalledWith(
          "Erreur",
          ERROR_MESSAGES.OPERATION_FAILED,
        ),
      );
    });

    it("declines only after confirmation", async () => {
      const { view, props } = renderSection({ sent: [], received: [received] });
      const { getByText } = await view;

      await fireEvent.press(getByText("Refuser"));
      expect(props.onRespond).not.toHaveBeenCalled();
      expect(alertSpy.mock.calls.at(-1)?.[0]).toContain("Refuser la demande");
      pressAlertButton(alertSpy, "Refuser");

      expect(props.onRespond).toHaveBeenCalledWith({
        id: "r1",
        accepted: false,
      });
    });

    it("declining a request already closed says so, never « Demande refusée »", async () => {
      const onRespond = jest
        .fn()
        .mockResolvedValue({ id: "r1", status: "CANCELLED" });
      const { view } = renderSection(
        { sent: [], received: [received] },
        { onRespond },
      );
      const { getByText } = await view;

      await fireEvent.press(getByText("Refuser"));
      pressAlertButton(alertSpy, "Refuser");

      await waitFor(() =>
        expect(alertSpy).toHaveBeenCalledWith(
          PARTNER_REQUESTS_COPY.NO_LONGER_CURRENT_TITLE,
          PARTNER_REQUESTS_COPY.NO_LONGER_CURRENT,
        ),
      );
      expect(announce).not.toHaveBeenCalledWith("Demande refusée");
    });

    it("shows the error when the answer fails", async () => {
      const onRespond = jest
        .fn()
        .mockRejectedValue(new Error("Cette demande a déjà été traitée."));
      const { view } = renderSection(
        { sent: [], received: [received] },
        { onRespond },
      );
      const { getByText } = await view;

      await fireEvent.press(getByText("Accepter"));

      await waitFor(() =>
        expect(alertSpy).toHaveBeenCalledWith(
          "Erreur",
          "Cette demande a déjà été traitée.",
        ),
      );
    });
  });

  describe("loading error", () => {
    it("shows an error row and retries on « Réessayer »", async () => {
      const onRetry = jest.fn();
      const { view } = renderSection(EMPTY, { loadError: true, onRetry });
      const { getByTestId, getByText } = await view;

      expect(getByText(PARTNER_REQUESTS_COPY.LOAD_ERROR)).toBeTruthy();
      await fireEvent.press(getByTestId("partner-requests-retry"));
      expect(onRetry).toHaveBeenCalledTimes(1);
      // The entry to send a request stays available.
      expect(getByTestId("partner-request-open")).toBeTruthy();
    });

    it("shows no error row when loading succeeded", async () => {
      const { view } = renderSection();
      const { queryByTestId } = await view;

      expect(queryByTestId("partner-requests-error")).toBeNull();
    });
  });
});
