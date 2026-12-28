import {
  PartnerSearchStyle,
  type PassportLevel,
  type Prisma,
} from "@prisma/client";
import { resolveDisciplineProfile } from "../common/competition-level";
import type {
  partnerSearchCandidateSelect,
  partnerSearchMatchListSelect,
  partnerSearchMatchSelect,
  partnerSearchMessageSelect,
} from "../utils/prisma-selects";
import type {
  PartnerSearchCardDto,
  PartnerSearchLevelDto,
  PartnerSearchMatchDto,
  PartnerSearchMessageDto,
} from "./dto/partner-search.dto";
import { partnerSearchRefusal } from "./partner-search-eligibility";

export type PartnerCandidateRow = Prisma.PartnerSearchProfileGetPayload<{
  select: typeof partnerSearchCandidateSelect;
}>;
export type PartnerMatchRow = Prisma.PartnerSearchMatchGetPayload<{
  select: typeof partnerSearchMatchSelect;
}>;
type PartnerMatchListRow = Prisma.PartnerSearchMatchGetPayload<{
  select: typeof partnerSearchMatchListSelect;
}>;
type MessageRow = Prisma.PartnerSearchMessageGetPayload<{
  select: typeof partnerSearchMessageSelect;
}>;
type PublicProfile = NonNullable<
  PartnerMatchRow["userA"]["partnerSearchProfile"]
>;

/** « Camille M. »: the full name stays between the two of them to give. */
export function partnerDisplayName(person: {
  firstName: string;
  lastName: string;
}): string {
  const initial = [...person.lastName.trim()][0];
  return initial
    ? `${person.firstName} ${initial.toUpperCase()}.`
    : person.firstName;
}

function levelsOf(
  styles: readonly PartnerSearchStyle[],
  person: PartnerCandidateRow["user"],
): PartnerSearchLevelDto[] {
  const profile = resolveDisciplineProfile(person);
  const byStyle: Record<
    PartnerSearchStyle,
    { competitionLevel: string | null; passportLevel: PassportLevel | null }
  > = {
    LATIN: {
      competitionLevel: profile.competitionLevelLatin,
      passportLevel: profile.passportLevelLatin,
    },
    STANDARD: {
      competitionLevel: profile.competitionLevelStandard,
      passportLevel: profile.passportLevelStandard,
    },
  };
  return styles.map((style) => ({ style, ...byStyle[style] }));
}

export function toPartnerCard(
  profile: PublicProfile,
  person: PartnerCandidateRow["user"],
): PartnerSearchCardDto {
  return {
    profileId: profile.id,
    displayName: partnerDisplayName(person),
    levels: levelsOf(profile.styles, person),
    danceRole: profile.danceRole,
    seekingRole: profile.seekingRole,
    goal: profile.goal,
    heightCm: profile.heightCm,
    minHeightCm: profile.minHeightCm,
    maxHeightCm: profile.maxHeightCm,
    region: profile.region,
    about: profile.about,
    photoIds: profile.photos.map((photo) => photo.id),
  };
}

export const otherUserId = (
  match: Pick<PartnerMatchRow, "userAId" | "userBId">,
  userId: string,
): string => (match.userAId === userId ? match.userBId : match.userAId);

/** The other one left, lost the access or deleted the profile. */
export function isMatchClosed(match: PartnerMatchRow, userId: string): boolean {
  const other = match.userAId === userId ? match.userB : match.userA;
  return (
    match.closedAt !== null ||
    other.disabledAt !== null ||
    other.partnerSearchProfile === null ||
    partnerSearchRefusal(other) !== null
  );
}

export const toMessageDto = (
  message: MessageRow,
  userId: string,
): PartnerSearchMessageDto => ({
  id: message.id,
  mine: message.senderId === userId,
  body: message.body,
  createdAt: message.createdAt,
  read: message.readAt !== null,
});

export function toMatchDto(
  match: PartnerMatchListRow,
  userId: string,
): PartnerSearchMatchDto {
  const other = match.userAId === userId ? match.userB : match.userA;
  const closed = isMatchClosed(match, userId);
  const last = match.messages.at(0);
  return {
    id: match.id,
    displayName: partnerDisplayName(other),
    closed,
    profile:
      closed || !other.partnerSearchProfile
        ? null
        : toPartnerCard(other.partnerSearchProfile, other),
    lastActivityAt: match.lastActivityAt,
    lastMessage: last ? toMessageDto(last, userId) : null,
    unread: last !== undefined && last.senderId !== userId && !last.readAt,
  };
}
