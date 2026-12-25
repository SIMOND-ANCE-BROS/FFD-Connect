import { act, renderHook } from "@testing-library/react-native";
import { Alert } from "react-native";
import { acceptCgu } from "../../../legal/cguConsent";
import * as AuthContext from "../../context/AuthContext";
import { ReportedError } from "../../services/formRefusal";
import { useRegisterLogic } from "../useRegisterLogic";

jest.mock("../../context/AuthContext", () => ({
  useAuthRepository: jest.fn(),
}));
jest.mock("react-native", () => ({
  Alert: { alert: jest.fn() },
  Platform: { OS: "ios" },
}));
const mockRefreshAuth = jest.fn().mockResolvedValue(undefined);
const mockLog = { info: jest.fn(), warn: jest.fn(), error: jest.fn() };
jest.mock("../../../../utils/logger", () => ({
  createLogger: () => ({
    info: (...a: unknown[]) => mockLog.info(...a) as unknown,
    warn: (...a: unknown[]) => mockLog.warn(...a) as unknown,
    error: (...a: unknown[]) => mockLog.error(...a) as unknown,
  }),
}));
jest.mock("../../../../stores/auth.store", () => ({
  useAuthStore: (selector: (s: Record<string, unknown>) => unknown) =>
    selector({ refreshAuth: mockRefreshAuth }),
}));
jest.mock("../../../legal/cguConsent", () => ({
  acceptCgu: jest.fn().mockResolvedValue(undefined),
}));
jest.mock("../../../legal/cguSubject", () => ({
  currentCguSubject: jest
    .fn()
    .mockResolvedValue({ kind: "account", id: "new-user" }),
}));
jest.mock("../../../../services/analytics", () => ({
  analytics: { logEvent: jest.fn() },
}));

/** A licence number encoding a birth date: a minor for the next few years. */
const MINOR_LICENSE = `${new Date().getUTCFullYear() - 12}0301-mar-le01`;
const ADULT_LICENSE = "19900101-dup-ga42";

describe("useRegisterLogic — parental consent (#61)", () => {
  const register = jest.fn().mockResolvedValue(undefined);
  const navigation = { navigate: jest.fn() } as unknown as Parameters<
    typeof useRegisterLogic
  >[0]["navigation"];

  beforeEach(() => {
    jest.clearAllMocks();
    (AuthContext.useAuthRepository as jest.Mock).mockReturnValue({
      register,
    });
  });

  async function fill(licenseNumber: string, parentEmail?: string) {
    const hook = await renderHook(() => useRegisterLogic({ navigation }));
    await act(async () => {
      hook.result.current.actions.setEmail("lea@example.fr");
      hook.result.current.actions.setPassword("Secret123!");
      hook.result.current.actions.setConfirmPassword("Secret123!");
      hook.result.current.actions.setLicenseNumber(licenseNumber);
      hook.result.current.actions.setLastName("Martin");
      hook.result.current.actions.setFirstName("Léa");
      hook.result.current.actions.toggleCguAccepted();
      if (parentEmail !== undefined) {
        hook.result.current.actions.setParentEmail(parentEmail);
      }
    });
    return hook;
  }

  it("asks a minor for a parent's address", async () => {
    const { result } = await fill(MINOR_LICENSE);
    expect(result.current.state.isMinor).toBe(true);

    await act(async () => result.current.actions.onRegister());

    expect(register).not.toHaveBeenCalled();
    expect(Alert.alert).toHaveBeenCalledWith(
      "Accord parental",
      expect.stringContaining("mineur(e)"),
    );
  });

  it("refuses the minor's own address as the parent's", async () => {
    const { result } = await fill(MINOR_LICENSE, " LEA@example.fr ");

    await act(async () => result.current.actions.onRegister());

    expect(register).not.toHaveBeenCalled();
    expect(Alert.alert).toHaveBeenCalledWith(
      "Accord parental",
      expect.stringContaining("différente"),
    );
  });

  it("sends the parent's address with a minor's registration", async () => {
    const { result } = await fill(MINOR_LICENSE, " parent@example.fr ");

    await act(async () => result.current.actions.onRegister());

    expect(register).toHaveBeenCalledWith(
      "lea@example.fr",
      "Secret123!",
      MINOR_LICENSE,
      "Martin",
      "Léa",
      "parent@example.fr",
    );
  });

  it("never asks an adult, and sends no parent address", async () => {
    const { result } = await fill(ADULT_LICENSE, "parent@example.fr");
    expect(result.current.state.isMinor).toBe(false);

    await act(async () => result.current.actions.onRegister());

    expect(register).toHaveBeenCalledWith(
      "lea@example.fr",
      "Secret123!",
      ADULT_LICENSE,
      "Martin",
      "Léa",
      undefined,
    );
  });

  // #894: the ticked box is the NEW account's acceptance, recorded on it
  // once registered (before the session opens and the gate checks).
  it("records the CGU acceptance on the new account", async () => {
    const { result } = await fill(ADULT_LICENSE);

    await act(async () => result.current.actions.onRegister());

    expect(acceptCgu).toHaveBeenCalledWith({ kind: "account", id: "new-user" });
    expect((acceptCgu as jest.Mock).mock.invocationCallOrder[0]).toBeLessThan(
      mockRefreshAuth.mock.invocationCallOrder[0],
    );
  });

  it.each([
    ["already reported by the service", ReportedError, 0],
    ["raised after the sign-up", Error, 1],
  ])("shows an error %s, reported once", async (_, ErrorType, errors) => {
    const text = "Le mot de passe doit contenir au moins une majuscule";
    register.mockRejectedValueOnce(new ErrorType(text));
    const { result } = await fill(ADULT_LICENSE);

    await act(async () => result.current.actions.onRegister());

    expect(Alert.alert).toHaveBeenCalledWith("Inscription impossible", text);
    expect(mockLog.error).toHaveBeenCalledTimes(errors);
  });

  it("stops an e-mail typo before the server does, in French", async () => {
    const { result } = await fill(ADULT_LICENSE);
    await act(async () => result.current.actions.setEmail("lea@example"));

    await act(async () => result.current.actions.onRegister());

    expect(Alert.alert).toHaveBeenCalledWith(
      "Erreur",
      "Veuillez entrer une adresse email valide.",
    );
    expect(register).not.toHaveBeenCalled();
  });
});
