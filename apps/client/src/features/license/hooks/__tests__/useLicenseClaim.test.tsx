import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook, waitFor } from "@testing-library/react-native";
import React from "react";
import { LicenseClaimApi } from "../../../../services/api/license-claim-api";
import { useAuthStore } from "../../../../stores/auth.store";
import {
  LICENSE_CLAIM_FRESH_MS,
  licenseClaimQueryKey,
  useLicenseClaim,
} from "../useLicenseClaim";

let mockFocusCallback: (() => void) | null = null;
jest.mock("@react-navigation/native", () => {
  const ReactActual = jest.requireActual<typeof React>("react");
  return {
    useFocusEffect: (callback: () => void) => {
      mockFocusCallback = callback;
      ReactActual.useEffect(() => callback(), [callback]);
    },
  };
});
jest.mock("../../../../services/api/license-claim-api", () => ({
  LicenseClaimApi: { getMine: jest.fn(), submit: jest.fn() },
}));

const getMine = LicenseClaimApi.getMine as jest.Mock;
const submit = LicenseClaimApi.submit as jest.Mock;
const claim = (status: string | null) => ({ hasLicense: false, status });
const KEY = licenseClaimQueryKey(false, null);

let client: QueryClient;
const wrapper = ({ children }: { children: React.ReactNode }) => (
  <QueryClientProvider client={client}>{children}</QueryClientProvider>
);

describe("useLicenseClaim (#987)", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    client = new QueryClient({
      defaultOptions: { queries: { retry: false, gcTime: Infinity } },
    });
    useAuthStore.setState({ impersonating: false, impersonatedName: null });
  });

  it.each([
    ["PENDING", 2],
    ["REJECTED", 1],
    ["AWAITING_PROOF", 1],
  ])("on focus, a %s state is read %i time(s)", async (status, reads) => {
    getMine.mockResolvedValue(claim(status));
    const { result } = await renderHook(() => useLicenseClaim(), { wrapper });
    await waitFor(() => expect(result.current.claim?.status).toBe(status));

    // Too recent to ask again, whatever the state.
    await act(async () => mockFocusCallback?.());
    expect(getMine).toHaveBeenCalledTimes(1);

    await act(async () => {
      client.setQueryData(KEY, claim(status), {
        updatedAt: Date.now() - LICENSE_CLAIM_FRESH_MS - 1,
      });
      mockFocusCallback?.();
    });
    expect(getMine).toHaveBeenCalledTimes(reads);
  });

  it("keeps the answer to a proof without another request", async () => {
    getMine.mockResolvedValue(claim("AWAITING_PROOF"));
    submit.mockResolvedValue({ hasLicense: true, status: "APPROVED" });
    const { result } = await renderHook(() => useLicenseClaim(), { wrapper });
    await waitFor(() => expect(result.current.claim).toBeDefined());

    await act(async () => {
      await result.current.submit.mutateAsync({
        licenseNumber: "FFD-1",
        photoUri: "file:///a.jpg",
      });
    });

    expect(submit).toHaveBeenCalledWith("FFD-1", "file:///a.jpg");
    await waitFor(() => expect(result.current.claim?.hasLicense).toBe(true));
    expect(getMine).toHaveBeenCalledTimes(1);
  });

  it("never shares a state between an account and an impersonated one", () => {
    expect(licenseClaimQueryKey(true, "Paul")).not.toEqual(KEY);
  });
});
