import {
  useInfiniteQuery,
  useMutation,
  useQueryClient,
} from "@tanstack/react-query";
import { ClubAnnouncementApi } from "../../../services/api/club-announcement-api";
import { useAuthStore } from "../../../stores/auth.store";

const ROOT = "club-announcements";

/**
 * The club's announcements, newest first, and sending one (#646). Scoped to
 * the account the session acts as: a support session keeps the cache alive.
 */
export function useClubAnnouncements() {
  const queryClient = useQueryClient();
  const impersonatedName = useAuthStore((s) =>
    s.impersonating ? `impersonating:${s.impersonatedName ?? ""}` : "self",
  );

  const announcements = useInfiniteQuery({
    queryKey: [ROOT, impersonatedName],
    queryFn: ({ pageParam }) => ClubAnnouncementApi.list(pageParam),
    initialPageParam: 0,
    getNextPageParam: ({ meta }) =>
      meta.hasMore ? meta.skip + meta.take : undefined,
    refetchOnWindowFocus: false,
    retry: false,
  });

  const send = useMutation({
    mutationFn: ClubAnnouncementApi.send,
    onSettled: () => queryClient.invalidateQueries({ queryKey: [ROOT] }),
  });

  return { announcements, send: send.mutateAsync };
}
