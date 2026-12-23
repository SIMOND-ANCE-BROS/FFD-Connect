import { Injectable } from "@nestjs/common";
import { PassportLevel, UserRole } from "@prisma/client";
import {
  COMPETITION_LEVELS,
  COUPLE_AGE_GROUPS,
  SOLO_AGE_GROUPS,
} from "../common/age-group";
import { DISCIPLINES } from "../common/competition-level";
import { AdminReferenceDataDto } from "./dto/admin-reference.dto";

@Injectable()
export class AdminReferenceService {
  referenceData(): AdminReferenceDataDto {
    return {
      categories: [...DISCIPLINES],
      ageGroups: [...COUPLE_AGE_GROUPS, ...SOLO_AGE_GROUPS],
      competitionLevels: [...COMPETITION_LEVELS],
      passportLevels: Object.values(PassportLevel),
      roles: Object.values(UserRole),
    };
  }
}
