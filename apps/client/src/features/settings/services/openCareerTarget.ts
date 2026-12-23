import type { QueryClient } from "@tanstack/react-query";
import type { AuthRole } from "../../../stores/auth.store";
import { PARTNER_REQUESTS_QUERY_ROOT } from "../../career/hooks/usePartnerRequests";
import type { NotificationTarget } from "./notificationTarget";

/**
 * Last step before following a notification to the Career tab (#1137); any
 * other target is returned as is.
 *
 * - The tab stays mounted, so opening it does not reload the couple requests
 *   the notification is about: they are marked stale, which refetches them.
 * - The tab only exists in the licensee space. In another space of a
 *   multi-profile account, the notification centre is opened instead.
 */
export function resolveCareerTarget(
  target: NotificationTarget,
  role: AuthRole | null,
  queryClient: QueryClient,
): NotificationTarget {
  if (target.screen !== "Main" || target.params?.screen !== "Career") {
    return target;
  }
  void queryClient.invalidateQueries({ queryKey: PARTNER_REQUESTS_QUERY_ROOT });
  // No role yet (older stored session): same default as the tabs.
  return !role || role === "LICENSEE"
    ? target
    : { screen: "Notifications", params: undefined };
}
