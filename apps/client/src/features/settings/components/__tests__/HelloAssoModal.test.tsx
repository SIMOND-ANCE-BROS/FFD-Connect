import { act, fireEvent, render } from "@testing-library/react-native";
import * as Clipboard from "expo-clipboard";
import React from "react";
import { Alert } from "react-native";
import { expectSiblingBackdrop } from "../../../../__tests__/mocks/modalA11y";
import { useTheme, ThemeContextType } from "../../../../context/ThemeContext";
import { ClubService } from "../../../club/services/ClubService";
import { openExternalUrl } from "../../../../utils/externalUrl";
import { HelloAssoModal } from "../HelloAssoModal";

jest.mock("../../../../context/ThemeContext");
jest.mock("../../../club/services/ClubService", () => ({
  ClubService: { connectHelloAsso: jest.fn() },
}));
jest.mock("../../../../components/AppButton");
jest.mock("../../../../components/AppText");
jest.mock("expo-clipboard", () => ({
  setStringAsync: jest.fn().mockResolvedValue(true),
}));
jest.mock("../../../../utils/externalUrl", () => ({
  openExternalUrl: jest.fn().mockResolvedValue(true),
}));

const mockUseTheme = useTheme as jest.MockedFunction<typeof useTheme>;
const mockConnect = ClubService.connectHelloAsso as jest.MockedFunction<
  typeof ClubService.connectHelloAsso
>;

const theme = {
  background: "#fff",
  surface: "#f7f7f7",
  text: "#111",
  textSecondary: "#666",
  border: "#e0e0e0",
  primary: "#004481",
};

describe("HelloAssoModal", () => {
  const onClose = jest.fn();
  const onSuccess = jest.fn();

  beforeEach(() => {
    jest.clearAllMocks();
    mockUseTheme.mockReturnValue({ theme } as unknown as ThemeContextType);
    jest.spyOn(Alert, "alert").mockImplementation(() => {});
  });

  async function renderModal(visible = true) {
    return await render(
      <HelloAssoModal
        visible={visible}
        onClose={onClose}
        onSuccess={onSuccess}
      />,
    );
  }

  it("renders the title when visible", async () => {
    const { getAllByText } = await renderModal();
    expect(getAllByText("Connecter HelloAsso").length).toBeGreaterThan(0);
  });

  it("calls onClose when cancel button is pressed", async () => {
    const { getByTestId } = await renderModal();
    await fireEvent.press(getByTestId("btn-Annuler"));
    expect(onClose).toHaveBeenCalled();
  });

  it("calls onClose when close button (✕) is pressed", async () => {
    const { getByText } = await renderModal();
    await fireEvent.press(getByText("✕"));
    expect(onClose).toHaveBeenCalled();
  });

  it("shows error alert when fields are empty", async () => {
    const { getByTestId } = await renderModal();
    await act(async () => {
      await fireEvent.press(getByTestId("btn-Connecter"));
    });
    expect(Alert.alert).toHaveBeenCalledWith(
      "Erreur",
      expect.stringMatching(/remplir/i),
    );
  });

  it("shows error when only some fields are filled", async () => {
    const { getByPlaceholderText, getByTestId } = await renderModal();
    await fireEvent.changeText(
      getByPlaceholderText("Client ID"),
      "my-client-id",
    );
    await act(async () => {
      await fireEvent.press(getByTestId("btn-Connecter"));
    });
    expect(Alert.alert).toHaveBeenCalledWith(
      "Erreur",
      expect.stringMatching(/remplir/i),
    );
  });

  const RESULT = {
    clubName: "Club",
    helloAssoConnected: true as const,
    organizationSlug: "mon-club",
    notificationUrlToRegister: null,
  };

  async function submitKey(id = "id", secret = "secret") {
    const screen = await renderModal();
    await fireEvent.changeText(screen.getByPlaceholderText("Client ID"), id);
    await fireEvent.changeText(
      screen.getByPlaceholderText("Client Secret"),
      secret,
    );
    await act(async () => {
      await fireEvent.press(screen.getByTestId("btn-Connecter"));
    });
    return screen;
  }

  it("sends the trimmed key alone: no organisation to type (#1582)", async () => {
    mockConnect.mockResolvedValue(RESULT);
    const { queryByLabelText } = await submitKey("  my-id  ", "  my-secret  ");

    expect(mockConnect).toHaveBeenCalledWith({
      clientId: "my-id",
      clientSecret: "my-secret",
    });
    expect(queryByLabelText("Nom de l’association sur HelloAsso")).toBeNull();
  });

  it("closes and reloads once the success is acknowledged", async () => {
    mockConnect.mockResolvedValue(RESULT);
    await submitKey();

    const [title, text, buttons] = (Alert.alert as jest.Mock).mock.calls[0];
    expect(title).toBe("Compte connecté");
    expect(text).toContain("« mon-club »");
    await act(async () => buttons[0].onPress());
    expect(onSuccess).toHaveBeenCalledTimes(1);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("gives the notification address to copy when HelloAsso refused it", async () => {
    const url = "https://api.example.com/hook";
    mockConnect.mockResolvedValue({
      ...RESULT,
      notificationUrlToRegister: url,
    });
    await submitKey();

    const [title, text, buttons] = (Alert.alert as jest.Mock).mock.calls[0];
    expect(title).toBe("Il reste une étape");
    expect(text).toContain(url);
    await act(async () => buttons[0].onPress());
    expect(Clipboard.setStringAsync).toHaveBeenCalledWith(url);
    expect(onSuccess).toHaveBeenCalledTimes(1);
  });

  it("asks for the association only when HelloAsso does not tell it", async () => {
    mockConnect.mockRejectedValueOnce({
      response: {
        data: {
          code: "HELLOASSO_ORGANIZATION_REQUIRED",
          message: "Saisissez son nom",
        },
      },
    });
    const { getByLabelText, getByTestId } = await submitKey();
    expect(Alert.alert).toHaveBeenCalledWith(
      "Compte non connecté",
      "Saisissez son nom",
    );

    // Still empty: nothing is sent.
    await act(async () => {
      await fireEvent.press(getByTestId("btn-Connecter"));
    });
    expect(mockConnect).toHaveBeenCalledTimes(1);

    // The plain name of the club is not what HelloAsso uses.
    await fireEvent.changeText(
      getByLabelText("Nom de l’association sur HelloAsso"),
      "Mon Club de Danse",
    );
    await act(async () => {
      await fireEvent.press(getByTestId("btn-Connecter"));
    });
    expect(Alert.alert).toHaveBeenLastCalledWith(
      "Nom non reconnu",
      expect.stringContaining("helloasso.com/associations/"),
    );
    expect(mockConnect).toHaveBeenCalledTimes(1);

    mockConnect.mockResolvedValue(RESULT);
    await fireEvent.changeText(
      getByLabelText("Nom de l’association sur HelloAsso"),
      " https://www.helloasso.com/associations/mon-club?x=1 ",
    );
    await act(async () => {
      await fireEvent.press(getByTestId("btn-Connecter"));
    });
    expect(mockConnect).toHaveBeenLastCalledWith({
      clientId: "id",
      clientSecret: "secret",
      organizationSlug: "mon-club",
    });
  });

  it("shows a fallback message when the server says nothing", async () => {
    mockConnect.mockRejectedValue(new Error("Network"));
    await submitKey();
    expect(Alert.alert).toHaveBeenCalledWith(
      "Compte non connecté",
      expect.stringMatching(/identifiants/i),
    );
  });

  it("shows the server's message, and keeps the form open", async () => {
    mockConnect.mockRejectedValue({
      response: { data: { message: "HelloAsso ne reconnaît pas cette clé." } },
    });
    await submitKey();
    expect(Alert.alert).toHaveBeenCalledWith(
      "Compte non connecté",
      "HelloAsso ne reconnaît pas cette clé.",
    );
    expect(onClose).not.toHaveBeenCalled();
  });

  it("opens HelloAsso", async () => {
    const { getByTestId } = await renderModal();
    await fireEvent.press(getByTestId("btn-Ouvrir HelloAsso"));
    expect(openExternalUrl).toHaveBeenCalledWith(
      "https://auth.helloasso.com/connexion",
    );
  });

  it("a11y (#356): backdrop is a sibling of the card and closes the modal", async () => {
    const { getByTestId, getAllByLabelText } = await renderModal();
    expectSiblingBackdrop(
      getByTestId("helloasso-backdrop"),
      getByTestId("helloasso-card"),
    );
    // Backdrop and header close button are two distinct "Fermer" buttons.
    expect(getAllByLabelText("Fermer", { exact: true })).toHaveLength(2);
    await fireEvent.press(getByTestId("helloasso-backdrop"));
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
