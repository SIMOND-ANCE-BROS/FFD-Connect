import {
  ForbiddenException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { UserRole } from "@prisma/client";
import { hasRole, rolesOf } from "../../auth/roles";
import { PrismaService } from "../../prisma/prisma.service";
import {
  competitionOrganizerSelect,
  userRolesClubNameSelect,
} from "../../utils/prisma-selects";
import { isOrganizedBy } from "../competition-organizer";

/** The authenticated caller, as set on `req.user` by the JWT strategy. */
export interface CompetitionActor {
  userId: string;
  role: string;
  roles?: readonly UserRole[];
}

/** Organising club stamped on a competition created by a CLUB account. */
export interface NewCompetitionOrganizer {
  /** Display label (the club's name). */
  organizer: string;
  /** Link to the club (#408), always set (#625). */
  organizerClubId: string;
}

/** Access rules on competitions (reads only, never writes). */
@Injectable()
export class CompetitionAccessService {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Check-in operations (scanner, volunteer links): STAFF and ADMIN on any
   * competition, a CLUB account only on a competition its club organizes.
   */
  async assertCanManageCheckIn(
    competitionId: string,
    actor: CompetitionActor,
  ): Promise<void> {
    return this.assertOrganizerOrStaff(competitionId, actor);
  }

  /**
   * Editing a competition (details, seat layout and its `priceCents`, which
   * the HelloAsso checkout charges, #381): same rule as check-in — STAFF and
   * ADMIN on any competition, a CLUB account only on a competition its club
   * organizes.
   */
  async assertCanManageCompetition(
    competitionId: string,
    actor: CompetitionActor,
  ): Promise<void> {
    return this.assertOrganizerOrStaff(competitionId, actor);
  }

  /**
   * Publishing or removing a competition's results (#690), which name third
   * parties: STAFF and ADMIN on any competition; a CLUB account only when it
   * is LINKED to an active club (`clubId`, club not disabled) and
   * that club is the one the competition is linked to (`organizerClubId`).
   * Stricter than `assertCanManageCompetition`, which accepts a disabled club.
   */
  async assertCanManageResults(
    competitionId: string,
    actor: CompetitionActor,
  ): Promise<void> {
    return this.assertOrganizerOrStaff(competitionId, actor, {
      requireActiveClubLink: true,
    });
  }

  /**
   * Organizer to stamp on a competition created through the API: the
   * caller's club for an account holding the CLUB role — its name as label
   * and its id as link (#408) — so it finds the competition in its club list
   * and can edit it afterwards, and cannot create one on behalf of another
   * club.
   *
   * Multi-profile accounts (#441): a CLUB account that also holds STAFF or
   * ADMIN is still stamped with its club — the club editor is the only
   * creation path, and a competition left without organiser never showed in
   * the club's list. No organiser (`undefined`) only for STAFF/ADMIN without
   * a club; a CLUB-only account without one is refused.
   */
  async organizerForNewCompetition(
    actor: CompetitionActor,
  ): Promise<NewCompetitionOrganizer | undefined> {
    const staffOrAdmin = this.isStaffOrAdmin(actor);
    if (staffOrAdmin && !hasRole(this.subjectOf(actor), UserRole.CLUB)) {
      return undefined;
    }

    const user = await this.prisma.user.findUnique({
      where: { id: actor.userId },
      select: userRolesClubNameSelect,
    });
    const clubName = (user?.club?.name ?? user?.clubName)?.trim();
    const organizerClubId =
      user && hasRole(user, UserRole.CLUB) ? user.clubId : null;
    if (!clubName || !organizerClubId) {
      if (staffOrAdmin) return undefined;
      throw new ForbiddenException(
        "Seul un compte club rattaché à un club peut créer une compétition",
      );
    }
    return { organizer: clubName, organizerClubId };
  }

  private subjectOf(actor: CompetitionActor): { roles: readonly string[] } {
    return { roles: actor.roles ?? rolesOf({ role: actor.role }) };
  }

  private isStaffOrAdmin(actor: CompetitionActor): boolean {
    const subject = this.subjectOf(actor);
    return hasRole(subject, UserRole.STAFF) || hasRole(subject, UserRole.ADMIN);
  }

  private async assertOrganizerOrStaff(
    competitionId: string,
    actor: CompetitionActor,
    options: { requireActiveClubLink?: boolean } = {},
  ): Promise<void> {
    if (this.isStaffOrAdmin(actor)) return;

    const [competition, user] = await Promise.all([
      this.prisma.competition.findUnique({
        where: { id: competitionId },
        select: competitionOrganizerSelect,
      }),
      this.prisma.user.findUnique({
        where: { id: actor.userId },
        select: userRolesClubNameSelect,
      }),
    ]);
    if (!competition) {
      throw new NotFoundException("Compétition non trouvée");
    }
    const unlinked =
      options.requireActiveClubLink === true &&
      (!user?.clubId || user.club?.disabledAt !== null);
    if (
      !user ||
      unlinked ||
      !hasRole(user, UserRole.CLUB) ||
      !isOrganizedBy(competition, user)
    ) {
      throw new ForbiddenException(
        "Réservé aux organisateurs de la compétition",
      );
    }
  }
}
