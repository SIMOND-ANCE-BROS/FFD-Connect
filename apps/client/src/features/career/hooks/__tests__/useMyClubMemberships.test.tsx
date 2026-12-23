import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook, waitFor } from "@testing-library/react-native";
import React, { PropsWithChildren } from "react";
import { ClubMembershipApi } from "../../../../services/api/club-membership-api";
import { useMyClubMemberships } from "../useMyClubMemberships";

jest.mock("../../../../services/api/club-membership-api", () => ({
  ClubMembershipApi: { getMine: jest.fn(), chooseMine: jest.fn() },
}));

const api = ClubMembershipApi as jest.Mocked<typeof ClubMembershipApi>;

const wrapper = ({ children }: PropsWithChildren) => {
  const [client] = React.useState(() => new QueryClient());
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
};

it("useMyClubMemberships reloads after a choice (#647)", async () => {
  const mine = [{ season: 2026, isOpen: true, plans: [], membership: null }];
  api.getMine.mockResolvedValue(mine);
  api.chooseMine.mockResolvedValue({} as never);
  const { result } = await renderHook(() => useMyClubMemberships(), {
    wrapper,
  });
  await waitFor(() => expect(result.current.campaigns).toEqual(mine));
  const body = { planId: "p", paymentMethod: "CASH" as const };
  await act(async () => {
    await result.current.choose({ season: 2026, body });
  });
  expect(api.chooseMine).toHaveBeenCalledWith(2026, body);
  await waitFor(() => expect(api.getMine).toHaveBeenCalledTimes(2));
});
