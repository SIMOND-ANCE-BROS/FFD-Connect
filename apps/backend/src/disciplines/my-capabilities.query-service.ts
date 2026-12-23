import type { DanceCapability } from "@ffd-connect/shared";
import { Injectable } from "@nestjs/common";
import { findClubIdByName } from "../competitions/competition-organizer";
import { PrismaService } from "../prisma/prisma.service";
import { userCapabilitySourceSelect } from "../utils/prisma-selects";
import {
  readClubDisciplines,
  readDefaultCapabilities,
} from "./club-disciplines";
import { knownCapabilities } from "./dance-capabilities";

/** What the app shows to a user, from their disciplines (ADR-0026, #1026). */
@Injectable()
export class MyCapabilitiesQueryService {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Union of the capabilities of the user's disciplines and of their club's.
   * A club that declared nothing does not widen what a dancer declared; when
   * neither declared anything, sport dance applies (the current screens).
   */
  async getMyCapabilities(userId: string): Promise<DanceCapability[]> {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: userCapabilitySourceSelect,
    });
    const own = (user?.disciplines ?? []).flatMap(
      (row) => row.discipline.domain.capabilities,
    );
    const clubId = user
      ? (user.clubId ?? (await findClubIdByName(this.prisma, user.clubName)))
      : null;
    const club = clubId ? await readClubDisciplines(this.prisma, clubId) : null;
    if (user?.disciplines.length || club?.declared) {
      return knownCapabilities([
        ...own,
        ...(club?.declared ? club.capabilities : []),
      ]);
    }
    return club?.capabilities ?? readDefaultCapabilities(this.prisma);
  }
}
