import { Prisma, UserRole } from "@prisma/client";
import { withActiveRole } from "../auth/roles";
import { sameClubName } from "../utils/club-name-filter";
import { idOnlySelect, userClubIdSelect } from "../utils/prisma-selects";

/**
 * The organising club of a competition (#408, #625): `organizerClubId`, and
 * nothing else, decides which club organises it (organiser rights, payment
 * credentials, payment notifications). `organizer` is a display label (FFD
 * company name). A competition without link is nobody's: the link is set when
 * a club creates it, by the FFD sync, and when a club takes the name of the
 * label (`linkCompetitionsNamedAfterClub`).
 *
 * The account side is `User.clubId`, and nothing else. `User.clubName` is a
 * label: it is turned into a link once, when a licence or a club gives the
 * account its club (`clubIdToLink`, `linkUsersNamedAfterClub`), and never read
 * to grant a right, list a member or address a notification.
 */
export interface CompetitionOrganizerRef {
  organizerClubId?: string | null;
}

/** A club account (or user) as seen by the organiser checks. */
export interface OrganizerClubActor {
  /** The account's club; null when it has none: organises nothing. */
  clubId: string | null;
}

/** Outcome of matching a free-text organiser name against `Club.name`. */
export type ClubNameMatch =
  | { kind: "match"; clubId: string }
  | { kind: "none" }
  | { kind: "ambiguous" };

type ClubReader = Pick<Prisma.TransactionClient, "club">;

/**
 * Matches an organiser name on `Club.name`: trimmed, case ignored. Two clubs
 * whose names only differ by case make the name ambiguous — never guessed.
 */
export async function matchClubByName(
  db: ClubReader,
  name: string | null | undefined,
): Promise<ClubNameMatch> {
  const trimmed = name?.trim();
  if (!trimmed) return { kind: "none" };
  const clubs = await db.club.findMany({
    where: { name: sameClubName(trimmed) },
    select: idOnlySelect,
    orderBy: { id: "asc" },
    take: 2,
  });
  if (clubs.length === 0) return { kind: "none" };
  if (clubs.length > 1) return { kind: "ambiguous" };
  return { kind: "match", clubId: clubs[0].id };
}

/** The id of the ONE club named `name`, or null (none, or ambiguous). */
export async function findClubIdByName(
  db: ClubReader,
  name: string | null | undefined,
): Promise<string | null> {
  const match = await matchClubByName(db, name);
  return match.kind === "match" ? match.clubId : null;
}

/**
 * Links to `club` the unlinked competitions whose label is its name (#625).
 * Call it in the transaction that gives the club this name (creation or
 * rename), once the name is known to be unique up to case: nothing else ever
 * links a competition synchronised before its club existed.
 */
export async function linkCompetitionsNamedAfterClub(
  tx: Pick<Prisma.TransactionClient, "competition">,
  club: { id: string; name: string },
): Promise<void> {
  await tx.competition.updateMany({
    where: { organizerClubId: null, organizer: sameClubName(club.name) },
    data: { organizerClubId: club.id },
  });
}

/**
 * Links to `club` the accounts that carry its name without a `clubId` (#625):
 * a licence only names a club, so whoever joined before the club existed here,
 * or while it was disabled, has no link yet. Same transaction and same
 * precondition as `linkCompetitionsNamedAfterClub`. A disabled club gets
 * nobody, as when an admin attaches a user; it is caught up on reactivation.
 */
export async function linkUsersNamedAfterClub(
  tx: Pick<Prisma.TransactionClient, "club" | "user">,
  name: string,
): Promise<void> {
  const club = await resolveActiveClubByName(tx, name);
  if (club.kind !== "match") return;
  await tx.user.updateMany({
    where: { clubId: null, clubName: sameClubName(name.trim()) },
    data: { clubId: club.clubId },
  });
}

/** Outcome of looking for the active club a name designates. */
type ActiveClubMatch = ClubNameMatch | { kind: "disabled" };

/**
 * The ONE ACTIVE club a name designates (case and surrounding spaces
 * ignored, #625 / #743). Never guessed: no club, several clubs (homonyms) or
 * a disabled club are reported as such. Never creates a club.
 */
async function resolveActiveClubByName(
  db: ClubReader,
  name: string | null | undefined,
): Promise<ActiveClubMatch> {
  const match = await matchClubByName(db, name);
  if (match.kind !== "match") return match;
  const active = await db.club.findFirst({
    where: { id: match.clubId, disabledAt: null },
    select: idOnlySelect,
  });
  return active ? { kind: "match", clubId: active.id } : { kind: "disabled" };
}

/**
 * The club to link to an account whose licence names one (#625): the link it
 * already has, else the ONE ACTIVE club that name designates, else none.
 * Write side only: every read goes by the stored link.
 */
export async function clubIdToLink(
  db: ClubReader,
  account: { clubId: string | null; clubName: string | null },
): Promise<string | null> {
  if (account.clubId) return account.clubId;
  const resolved = await resolveActiveClubByName(db, account.clubName);
  return resolved.kind === "match" ? resolved.clubId : null;
}

/** The club whose members a club account lists, and the matching filter. */
export interface ClubMembersScope {
  clubId: string;
  /** `User` filter selecting the members of `clubId`. */
  members: Prisma.UserWhereInput;
}

/**
 * The members a club account sees in its lists (#749): the users linked to
 * its club. An account without club lists nobody: `null`.
 */
export function clubMembersScopeOf(account: {
  clubId?: string | null;
}): ClubMembersScope | null {
  if (!account.clubId) return null;
  return { clubId: account.clubId, members: { clubId: account.clubId } };
}

/** Current licensees of the club a club account administers (#647, #646). */
export async function clubLicenseesWhere(
  db: Pick<Prisma.TransactionClient, "user">,
  clubUserId: string,
): Promise<Prisma.UserWhereInput> {
  const account = await db.user.findUniqueOrThrow({
    where: { id: clubUserId },
    select: userClubIdSelect,
  });
  const scope = clubMembersScopeOf(account);
  // Same rule as the member lists (#749): no club, nobody.
  if (!scope) return { id: { in: [] } };
  return { AND: [withActiveRole(UserRole.LICENSEE), scope.members] };
}

/**
 * Whether a club account and a member belong to the same club (#625): by id
 * only, since two clubs may share a name. Without a club, nobody does.
 */
export function isSameClub(
  account: OrganizerClubActor,
  member: OrganizerClubActor,
): boolean {
  return !!account.clubId && account.clubId === member.clubId;
}

/**
 * Whether `actor`'s club organises the competition. The one rule of the edit
 * rights (CompetitionAccessService) and the `isOrganizedByMyClub` flag; the
 * lists filter on the same link with `organizedByClubWhere`.
 */
export function isOrganizedBy(
  competition: CompetitionOrganizerRef,
  actor: OrganizerClubActor,
): boolean {
  return !!actor.clubId && competition.organizerClubId === actor.clubId;
}

/**
 * Prisma filter selecting the competitions `actor`'s club organises. `null`
 * when the actor has no club id: it organises nothing (#625).
 */
export function organizedByClubWhere(
  actor: OrganizerClubActor,
): Prisma.CompetitionWhereInput | null {
  return actor.clubId ? { organizerClubId: actor.clubId } : null;
}
