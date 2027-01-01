/**
 * React Query key factory.
 *
 * Centralizes all query keys to prevent typo-induced cache misses.
 * Use these instead of inline string arrays:
 *
 *   // Before
 *   queryKey: ["competition", id]
 *
 *   // After
 *   queryKey: queryKeys.competitions.detail(id)
 */

/** The career copy is neither shown nor kept past this age (#1542). */
export const SAVED_CAREER_MAX_AGE_MS = 24 * 60 * 60 * 1000;

export const queryKeys = {
  competitions: {
    all: ["competitions"] as const,
    /** One paginated list per status tab: the server sorts each its own way. */
    list: (period: string, registered: boolean) =>
      ["competitions", "list", period, registered] as const,
    detail: (id: string, role?: string) =>
      role
        ? (["competition", id, role] as const)
        : (["competition", id] as const),
    registrants: (eventId: string) => ["eventRegistrants", eventId] as const,
  },
  /** Upcoming events of the federal calendar, competitions aside. */
  federalEvents: ["federal-events"] as const,
  registrations: {
    my: ["myRegistrations"] as const,
  },
  career: {
    /**
     * Partnerships (/career/me) of the account the session acts as. `scope`
     * keeps an impersonated account apart from the admin's own one:
     * impersonation keeps the persisted cache, only logout clears it.
     */
    me: (scope: string) => ["career", "me", "partnerships", scope] as const,
  },
  /** Copy kept on the phone without the partners (#1542), same `scope`. */
  savedCareer: {
    root: "career-saved",
    me: (scope: string) => ["career-saved", scope] as const,
  },
  club: {
    members: ["clubMembers"] as const,
    registrationMode: ["clubRegistrationMode"] as const,
    myRegistrationMode: ["myClubRegistrationMode"] as const,
    pendingRegistrations: ["clubPendingRegistrations"] as const,
    partnerships: (activeOnly?: boolean) =>
      activeOnly !== undefined
        ? (["clubPartnerships", activeOnly] as const)
        : (["clubPartnerships"] as const),
    partnershipClubs: ["clubPartnershipClubs"] as const,
    soloTeams: {
      all: ["clubSoloTeams"] as const,
      detail: (teamId: string) => ["clubSoloTeam", teamId] as const,
    },
  },
} as const;
