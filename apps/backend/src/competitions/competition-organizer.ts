import { Prisma, UserRole } from "@prisma/client";
import { withActiveRole } from "../auth/roles";
import { sameClubName } from "../utils/club-name-filter";
import { idOnlySelect, userClubRefSelect } from "../utils/prisma-selects";

/**
 * The organising club of a competition (#408, #625): `organizerClubId`, and
 * nothing else, decides which club organises it (organiser rights, payment
 * credentials, payment notifications). `organizer` is a display label (FFD
 * company name). A competition without link is nobody's: the link is set when
 * a club creates it, by the FFD sync, and when a club takes the name of the
 * label (`linkCompetitionsNamedAfterClub`).
 *
 * The account side is always a club id too: a legacy account without `clubId`
 * counts only once resolved to the one active club its name designates
 * (`organizerActorOf`).
 */
export interface CompetitionOrganizerRef {
  organizerClubId?: string | null;
}

/** A club account (or user) as seen by the organiser checks. */
export interface OrganizerClubActor {
  /** The account's club; null when it resolves to none: organises nothing. */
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

/** Outcome of resolving a legacy club account (no `clubId`) by its name. */
export type LegacyClubResolution = ClubNameMatch | { kind: "disabled" };

/**
 * The ONE ACTIVE club a legacy club account's name designates (case and
 * surrounding spaces ignored, #625 / #743). Never guessed: no club, several
 * clubs (homonyms) or a disabled club are reported as such, and the caller
 * refuses or grants nothing. Never creates a club.
 */
export async function resolveActiveClubByName(
  db: ClubReader,
  name: string | null | undefined,
): Promise<LegacyClubResolution> {
  const match = await matchClubByName(db, name);
  if (match.kind !== "match") return match;
  const active = await db.club.findFirst({
    where: { id: match.clubId, disabledAt: null },
    select: idOnlySelect,
  });
  return active ? { kind: "match", clubId: active.id } : { kind: "disabled" };
}

/**
 * The organiser-check actor of a user (#625). A linked account is its club.
 * A legacy account without `clubId` is resolved to the ONE ACTIVE club its
 * name designates (`resolveActiveClubByName`); a name designating no club,
 * several clubs (homonyms) or a disabled club leaves it without id — and an
 * actor without a club id organises nothing.
 */
export async function organizerActorOf(
  db: ClubReader,
  user: { clubId: string | null; clubName: string | null },
): Promise<OrganizerClubActor> {
  if (user.clubId) return { clubId: user.clubId };
  const resolved = await resolveActiveClubByName(db, user.clubName);
  return { clubId: resolved.kind === "match" ? resolved.clubId : null };
}

/** The club whose members a club account lists, and the matching filter. */
export interface ClubMembersScope {
  clubId: string;
  /** `User` filter selecting the members of `clubId`. */
  members: Prisma.UserWhereInput;
}

/**
 * The members a club account sees in its lists (#749). A linked account
 * lists the users linked to its club. A legacy account without `clubId` is
 * first resolved to the ONE ACTIVE club its name designates
 * (`organizerActorOf`); it then lists that club's linked users plus the
 * legacy users named after it — safe because the name designates this club
 * alone. An account that resolves to no club (no name, unknown name,
 * homonyms, disabled club) lists nobody: `null`. Never `User.clubName`
 * compared on its own — a homonym club's members would appear.
 */
export async function clubMembersScopeOf(
  db: ClubReader,
  account: { clubId: string | null; clubName: string | null },
): Promise<ClubMembersScope | null> {
  if (account.clubId) {
    return { clubId: account.clubId, members: { clubId: account.clubId } };
  }
  const name = account.clubName?.trim();
  if (!name) return null;
  const { clubId } = await organizerActorOf(db, {
    clubId: null,
    clubName: name,
  });
  if (!clubId) return null;
  return {
    clubId,
    members: {
      OR: [{ clubId }, { clubId: null, clubName: sameClubName(name) }],
    },
  };
}

/** Current licensees of the club a club account administers (#647, #646). */
export async function clubLicenseesWhere(
  db: ClubReader & Pick<Prisma.TransactionClient, "user">,
  clubUserId: string,
): Promise<Prisma.UserWhereInput> {
  const account = await db.user.findUniqueOrThrow({
    where: { id: clubUserId },
    select: userClubRefSelect,
  });
  const scope = await clubMembersScopeOf(db, account);
  // Same rule as the member lists (#749): no resolvable club, nobody.
  if (!scope) return { id: { in: [] } };
  return { AND: [withActiveRole(UserRole.LICENSEE), scope.members] };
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

/**
 * Users addressed as `club`'s managers by a notification (#625): accounts
 * linked to it, plus legacy accounts without `clubId` named after it — only
 * while that name designates this club alone. With a homonym club (same name
 * up to case), legacy accounts are never addressed: they could belong to
 * either.
 */
export async function clubManagersOfClubWhere(
  db: ClubReader,
  club: { id: string; name: string },
): Promise<Prisma.UserWhereInput> {
  const uniqueName = (await findClubIdByName(db, club.name)) === club.id;
  if (!uniqueName) return { clubId: club.id };
  return {
    OR: [
      { clubId: club.id },
      { clubId: null, clubName: sameClubName(club.name.trim()) },
    ],
  };
}
