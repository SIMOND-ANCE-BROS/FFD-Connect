import { QueryClient } from "@tanstack/react-query";
import { partnerRequestsQueryKey } from "../../../career/hooks/usePartnerRequests";
import {
  notificationTargetOf,
  NotificationTarget,
} from "../notificationTarget";
import { resolveCareerTarget } from "../openCareerTarget";

const received = notificationTargetOf({
  type: "partner_request_received",
  partnerRequestId: "r1",
}) as NotificationTarget;
const key = partnerRequestsQueryKey(false, null);

describe("resolveCareerTarget (#1137)", () => {
  let client: QueryClient;
  beforeEach(() => {
    client = new QueryClient();
    client.setQueryData(key, { sent: [], received: [] });
  });
  afterEach(() => client.clear());

  it("opens the Career tab and reloads the couple requests", () => {
    expect(resolveCareerTarget(received, "LICENSEE", client)).toEqual({
      screen: "Main",
      params: { screen: "Career" },
    });
    expect(client.getQueryState(key)?.isInvalidated).toBe(true);
  });

  it.each(["CLUB", "STAFF", "ADMIN"] as const)(
    "falls back to the notification centre in the %s space, which has no Career tab",
    (role) => {
      expect(resolveCareerTarget(received, role, client)).toEqual({
        screen: "Notifications",
        params: undefined,
      });
    },
  );

  it("leaves any other target alone", () => {
    const target: NotificationTarget = {
      screen: "ClubCouples",
      params: undefined,
    };
    expect(resolveCareerTarget(target, "CLUB", client)).toBe(target);
    expect(client.getQueryState(key)?.isInvalidated).toBe(false);
  });
});
