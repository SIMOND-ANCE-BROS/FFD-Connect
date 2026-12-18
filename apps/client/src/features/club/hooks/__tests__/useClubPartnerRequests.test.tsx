import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook, waitFor } from "@testing-library/react-native";
import React, { PropsWithChildren } from "react";
import { PartnerRequestApi } from "../../../../services/api/partner-request-api";
import { useAuthStore } from "../../../../stores/auth.store";
import {
  clubPartnerRequestsQueryKey,
  useClubPartnerRequests,
} from "../useClubPartnerRequests";

jest.mock("../../../../services/api/partner-request-api", () => ({
  PartnerRequestApi: {
    getClubRequests: jest.fn(),
    validate: jest.fn(),
  },
}));

const api = PartnerRequestApi as jest.Mocked<typeof PartnerRequestApi>;

const request = {
  id: "r1",
  createdAt: "2026-12-01T10:00:00.000Z",
  partnerRespondedAt: "2026-12-02T10:00:00.000Z",
  requester: { id: "u1", firstName: "Léa", lastName: "Martin", clubName: "A" },
  partner: { id: "u2", firstName: "Tom", lastName: "Durand", clubName: "A" },
  interClub: false,
  coupleAgeGroup: "Adulte",
  suggestedLevelLatin: "D",
  suggestedLevelStandard: null,
  suggestedCategories: ["Latine"],
};

let client: QueryClient;
const wrapper = ({ children }: PropsWithChildren) => (
  <QueryClientProvider client={client}>{children}</QueryClientProvider>
);

describe("clubPartnerRequestsQueryKey", () => {
  it("scopes the cache to the impersonated club", () => {
    expect(clubPartnerRequestsQueryKey(false, null)).toEqual([
      "club-partner-requests",
      "self",
    ]);
    expect(clubPartnerRequestsQueryKey(true, "Club A")).toEqual([
      "club-partner-requests",
      "impersonating:Club A",
    ]);
  });
});

describe("useClubPartnerRequests (#875)", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    useAuthStore.setState({ impersonating: false, impersonatedName: null });
    api.getClubRequests.mockResolvedValue([request]);
  });

  it("loads the requests waiting for the club", async () => {
    const { result } = await renderHook(() => useClubPartnerRequests(), {
      wrapper,
    });
    await waitFor(() => expect(result.current.requests).toEqual([request]));
  });

  it("flags a failed load, then clears it once a retry succeeds", async () => {
    api.getClubRequests.mockRejectedValueOnce(new Error("boom"));
    const { result } = await renderHook(() => useClubPartnerRequests(), {
      wrapper,
    });
    await waitFor(() => expect(result.current.isError).toBe(true));
    expect(result.current.requests).toEqual([]);

    await act(async () => {
      await result.current.refetch();
    });

    await waitFor(() => expect(result.current.isError).toBe(false));
    expect(result.current.requests).toEqual([request]);
  });

  it("is not in error after a successful load", async () => {
    const { result } = await renderHook(() => useClubPartnerRequests(), {
      wrapper,
    });
    await waitFor(() => expect(result.current.requests).toEqual([request]));
    expect(result.current.isError).toBe(false);
  });

  it("does not load when disabled", async () => {
    const { result } = await renderHook(() => useClubPartnerRequests(false), {
      wrapper,
    });
    expect(result.current.requests).toEqual([]);
    expect(api.getClubRequests).not.toHaveBeenCalled();
  });

  it("validates, then refreshes the requests and the couples", async () => {
    api.validate.mockResolvedValue({
      id: "r1",
      status: "ACCEPTED",
      partnershipId: "p1",
      partnershipStatus: "ACTIVE",
    });
    const invalidate = jest.spyOn(client, "invalidateQueries");
    const { result } = await renderHook(() => useClubPartnerRequests(), {
      wrapper,
    });
    await waitFor(() => expect(api.getClubRequests).toHaveBeenCalledTimes(1));

    await act(async () => {
      await result.current.validateRequest({ id: "r1", accepted: true });
    });

    expect(api.validate).toHaveBeenCalledWith("r1", true);
    expect(invalidate).toHaveBeenCalledWith({
      queryKey: ["club-partner-requests"],
    });
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ["clubPartnerships"] });
    await waitFor(() => expect(api.getClubRequests).toHaveBeenCalledTimes(2));
    expect(result.current.busyId).toBeNull();
  });
});
