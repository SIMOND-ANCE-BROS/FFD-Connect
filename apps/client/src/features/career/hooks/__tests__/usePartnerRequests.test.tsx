import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook, waitFor } from "@testing-library/react-native";
import React, { PropsWithChildren } from "react";
import { PartnerRequestApi } from "../../../../services/api/partner-request-api";
import { useAuthStore } from "../../../../stores/auth.store";
import {
  partnerRequestsQueryKey,
  usePartnerRequests,
} from "../usePartnerRequests";

jest.mock("../../../../services/api/partner-request-api", () => ({
  PartnerRequestApi: {
    getMine: jest.fn(),
    create: jest.fn(),
    respond: jest.fn(),
    cancel: jest.fn(),
  },
}));

const api = PartnerRequestApi as jest.Mocked<typeof PartnerRequestApi>;

const mine = {
  sent: [
    {
      id: "s1",
      partnerLicenseNumber: "FFD-2",
      status: "PENDING_PARTNER" as const,
      createdAt: "2026-12-01T10:00:00.000Z",
      partner: null,
    },
  ],
  received: [],
};

const wrapper = ({ children }: PropsWithChildren) => {
  const [client] = React.useState(
    () => new QueryClient({ defaultOptions: { queries: { retry: false } } }),
  );
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
};

describe("partnerRequestsQueryKey", () => {
  it("scopes the cache to the impersonated dancer", () => {
    expect(partnerRequestsQueryKey(false, null)).toEqual([
      "partner-requests",
      "me",
      "self",
    ]);
    expect(partnerRequestsQueryKey(true, "Léa Martin")).toEqual([
      "partner-requests",
      "me",
      "impersonating:Léa Martin",
    ]);
  });
});

describe("usePartnerRequests (#875)", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    useAuthStore.setState({ impersonating: false, impersonatedName: null });
    api.getMine.mockResolvedValue(mine);
  });

  it("starts empty, then loads the dancer's requests", async () => {
    const { result } = await renderHook(() => usePartnerRequests(), {
      wrapper,
    });
    await waitFor(() => expect(result.current.requests).toEqual(mine));
    expect(api.getMine).toHaveBeenCalledTimes(1);
  });

  it("flags a failed load (lists unknown, not empty)", async () => {
    api.getMine.mockRejectedValue(new Error("boom"));
    const { result } = await renderHook(() => usePartnerRequests(), {
      wrapper,
    });
    await waitFor(() => expect(result.current.isLoading).toBe(false));
    expect(result.current.isError).toBe(true);
    expect(result.current.requests).toEqual({ sent: [], received: [] });
  });

  it("clears the error once a retry succeeds", async () => {
    api.getMine.mockRejectedValueOnce(new Error("boom"));
    const { result } = await renderHook(() => usePartnerRequests(), {
      wrapper,
    });
    await waitFor(() => expect(result.current.isError).toBe(true));

    await act(async () => {
      await result.current.refetch();
    });

    await waitFor(() => expect(result.current.isError).toBe(false));
    expect(result.current.requests).toEqual(mine);
  });

  it("is not in error when the API reads as empty (store review, 404)", async () => {
    api.getMine.mockResolvedValue({ sent: [], received: [] });
    const { result } = await renderHook(() => usePartnerRequests(), {
      wrapper,
    });
    await waitFor(() => expect(result.current.isLoading).toBe(false));
    expect(result.current.isError).toBe(false);
  });

  it("creates a request and reloads the list", async () => {
    api.create.mockResolvedValue({
      id: "s2",
      partnerLicenseNumber: "FFD-3",
      status: "PENDING_PARTNER",
      createdAt: "2026-12-02T10:00:00.000Z",
    });
    const { result } = await renderHook(() => usePartnerRequests(), {
      wrapper,
    });
    await waitFor(() => expect(api.getMine).toHaveBeenCalledTimes(1));

    await act(async () => {
      await result.current.createRequest("FFD-3");
    });

    expect(api.create).toHaveBeenCalledWith("FFD-3");
    await waitFor(() => expect(api.getMine).toHaveBeenCalledTimes(2));
  });

  it("answers a request, and reloads even when it was already handled", async () => {
    api.respond.mockRejectedValue(new Error("Déjà traitée"));
    const { result } = await renderHook(() => usePartnerRequests(), {
      wrapper,
    });
    await waitFor(() => expect(api.getMine).toHaveBeenCalledTimes(1));

    await act(async () => {
      await expect(
        result.current.respondToRequest({ id: "r1", accepted: false }),
      ).rejects.toThrow("Déjà traitée");
    });

    expect(api.respond).toHaveBeenCalledWith("r1", false);
    await waitFor(() => expect(api.getMine).toHaveBeenCalledTimes(2));
  });

  it("marks the request being cancelled as busy", async () => {
    let finish: () => void = () => {};
    api.cancel.mockImplementation(
      () =>
        new Promise((resolve) => {
          finish = () => resolve({ id: "s1", status: "CANCELLED" });
        }),
    );
    const { result } = await renderHook(() => usePartnerRequests(), {
      wrapper,
    });
    await waitFor(() => expect(api.getMine).toHaveBeenCalledTimes(1));

    let pending: Promise<unknown> = Promise.resolve();
    await act(async () => {
      pending = result.current.cancelRequest("s1");
    });
    await waitFor(() => expect(result.current.busyId).toBe("s1"));

    await act(async () => {
      finish();
      await pending;
    });
    await waitFor(() => expect(result.current.busyId).toBeNull());
    expect(api.cancel).toHaveBeenCalledWith("s1");
  });
});
