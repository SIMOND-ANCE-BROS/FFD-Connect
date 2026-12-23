// Side-effect: configures the generated OpenAPI client (baseUrl + auth + refresh).
import "../../api/client";
import { isDanceCapability, type DanceCapability } from "@ffd-connect/shared";
import {
  clubDisciplinesControllerGetMyClubDisciplines,
  clubDisciplinesControllerSetMyClubDisciplines,
  disciplinesControllerGetCatalog,
  myCapabilitiesControllerGetMyCapabilities,
  type ClubDisciplinesDto,
  type DanceDomainCatalogItemDto,
} from "../../api/generated";
import { ERROR_MESSAGES } from "../../constants/errorMessages";

export type { ClubDisciplinesDto, DanceDomainCatalogItemDto };

/** Failure of a change; `message` is written for the club (French). */
export class ClubDisciplinesApiError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ClubDisciplinesApiError";
  }
}

function isClubDisciplines(data: unknown): data is ClubDisciplinesDto {
  const value = data as Partial<ClubDisciplinesDto> | null | undefined;
  return Array.isArray(value?.disciplines) && Array.isArray(value.capabilities);
}

/** 400 and 403 (support session) carry a French message for the user. */
function refusal(status: number | undefined, error: unknown): string {
  const message = (error as { message?: unknown } | null | undefined)?.message;
  if (status === 400 || status === 403) {
    if (Array.isArray(message)) return message.join("\n");
    if (typeof message === "string" && message) return message;
  }
  return ERROR_MESSAGES.OPERATION_FAILED;
}

/** Disciplines offered by the club (ADR-0026, #1025). */
export const ClubDisciplinesApi = {
  /**
   * The club's disciplines, or null when the server cannot tell: backend
   * older than #1025 (404), or the store-review account reading `{}`.
   */
  async getMine(): Promise<ClubDisciplinesDto | null> {
    const { data, error, response } =
      await clubDisciplinesControllerGetMyClubDisciplines();
    if (error !== undefined && response?.status !== 404) {
      throw new ClubDisciplinesApiError(ERROR_MESSAGES.LOADING_FAILED);
    }
    return isClubDisciplines(data) ? data : null;
  },

  /** Dance domains and their active disciplines, in display order. */
  async getCatalog(): Promise<DanceDomainCatalogItemDto[]> {
    const { data, error } = await disciplinesControllerGetCatalog();
    if (error !== undefined) {
      throw new ClubDisciplinesApiError(ERROR_MESSAGES.LOADING_FAILED);
    }
    return Array.isArray(data?.domains) ? data.domains : [];
  },

  /**
   * What the app shows to the connected account (#1026), or null when the
   * server cannot tell (older backend, store-review account reading `{}`).
   */
  async getMyCapabilities(): Promise<DanceCapability[] | null> {
    const { data, error, response } =
      await myCapabilitiesControllerGetMyCapabilities();
    if (error !== undefined && response?.status !== 404) {
      throw new ClubDisciplinesApiError(ERROR_MESSAGES.LOADING_FAILED);
    }
    const values: unknown = data?.capabilities;
    return Array.isArray(values) ? values.filter(isDanceCapability) : null;
  },

  /** Replaces the club's list and returns the stored one. */
  async setMine(disciplineCodes: string[]): Promise<ClubDisciplinesDto> {
    let result;
    try {
      result = await clubDisciplinesControllerSetMyClubDisciplines({
        body: { disciplineCodes },
      });
    } catch {
      throw new ClubDisciplinesApiError(ERROR_MESSAGES.NETWORK_ERROR);
    }
    if (result.error !== undefined || !isClubDisciplines(result.data)) {
      throw new ClubDisciplinesApiError(
        refusal(result.response?.status, result.error),
      );
    }
    return result.data;
  },
};
