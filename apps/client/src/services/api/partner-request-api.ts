// Side-effect: configures the generated OpenAPI client (baseUrl + auth + refresh).
import "../../api/client";
import {
  clubsControllerGetPartnerRequests,
  clubsControllerValidatePartnerRequest,
  partnerRequestControllerCancel,
  partnerRequestControllerCreate,
  partnerRequestControllerGetMine,
  partnerRequestControllerRespond,
  type ClubPartnerRequestDto,
  type MyPartnerRequestsDto,
  type PartnerRequestCreatedDto,
  type PartnerRequestReceivedDto,
  type PartnerRequestSentDto,
  type PartnerRequestStatus,
  type PartnerRequestStatusDto,
  type PartnerRequestValidatedDto,
} from "../../api/generated";
import { ERROR_MESSAGES } from "../../constants/errorMessages";

export type {
  ClubPartnerRequestDto,
  MyPartnerRequestsDto,
  PartnerRequestCreatedDto,
  PartnerRequestReceivedDto,
  PartnerRequestSentDto,
  PartnerRequestStatus,
  PartnerRequestStatusDto,
  PartnerRequestValidatedDto,
};

/**
 * Failure of a couple request call (#875). `message` is written for the user
 * (French); `status` lets the caller adapt (absent = network).
 */
export class PartnerRequestApiError extends Error {
  readonly status: number | undefined;

  constructor(message: string, status: number | undefined) {
    super(message);
    this.name = "PartnerRequestApiError";
    this.status = status;
  }
}

export const PARTNER_REQUEST_MESSAGES = {
  tooMany: "Trop de demandes. Réessayez dans quelques minutes.",
} as const;

/** The server's French message (`{ message }` body), string or list. */
function serverMessage(error: unknown): string | undefined {
  if (typeof error !== "object" || error === null) return undefined;
  const message = (error as { message?: unknown }).message;
  if (Array.isArray(message)) {
    const lines = message.filter(
      (m): m is string => typeof m === "string" && m.trim().length > 0,
    );
    return lines.length ? lines.join("\n") : undefined;
  }
  return typeof message === "string" && message.trim() ? message : undefined;
}

/**
 * 400 (no club, own number, too many open requests), 403 (support session),
 * 404 and 409 (already handled) carry a French message written for the user.
 */
const SERVER_EXPLAINED = new Set([400, 403, 404, 409]);

export function toPartnerRequestError(
  status: number | undefined,
  error: unknown,
  fallback: string = ERROR_MESSAGES.OPERATION_FAILED,
): PartnerRequestApiError {
  if (status === undefined) {
    return new PartnerRequestApiError(ERROR_MESSAGES.NETWORK_ERROR, undefined);
  }
  if (status === 429) {
    return new PartnerRequestApiError(PARTNER_REQUEST_MESSAGES.tooMany, status);
  }
  const message = SERVER_EXPLAINED.has(status)
    ? serverMessage(error)
    : undefined;
  return new PartnerRequestApiError(message ?? fallback, status);
}

type Result<T> = {
  data?: T;
  error?: unknown;
  response?: { status: number };
};

/** Runs a write call and returns its body, or throws a user-facing error. */
async function write<T>(call: () => Promise<Result<T>>): Promise<T> {
  let result: Result<T>;
  try {
    result = await call();
  } catch {
    throw toPartnerRequestError(undefined, undefined);
  }
  if (result.error !== undefined || result.data === undefined) {
    throw toPartnerRequestError(result.response?.status, result.error);
  }
  return result.data;
}

/** Runs a read call; a backend older than #875 (404) reads as `empty`. */
async function read<T>(
  call: () => Promise<Result<unknown>>,
  normalise: (data: unknown) => T,
  empty: T,
): Promise<T> {
  let result: Result<unknown>;
  try {
    result = await call();
  } catch {
    throw new PartnerRequestApiError(ERROR_MESSAGES.LOADING_FAILED, undefined);
  }
  const status = result.response?.status;
  if (status === 404) return empty;
  if (result.error !== undefined) {
    throw new PartnerRequestApiError(ERROR_MESSAGES.LOADING_FAILED, status);
  }
  return normalise(result.data);
}

/** The store-review account reads `{}`: missing lists are empty. */
function normaliseMine(data: unknown): MyPartnerRequestsDto {
  const value = data as Partial<MyPartnerRequestsDto> | null | undefined;
  return {
    sent: Array.isArray(value?.sent) ? value.sent : [],
    received: Array.isArray(value?.received) ? value.received : [],
  };
}

function normaliseClubList(data: unknown): ClubPartnerRequestDto[] {
  return Array.isArray(data) ? (data as ClubPartnerRequestDto[]) : [];
}

export const PartnerRequestApi = {
  /** Asks for a couple with the licensee holding this exact number. */
  create(licenseNumber: string): Promise<PartnerRequestCreatedDto> {
    return write(() =>
      partnerRequestControllerCreate({ body: { licenseNumber } }),
    );
  },

  /** Requests I sent and requests waiting for my answer. */
  getMine(): Promise<MyPartnerRequestsDto> {
    return read(() => partnerRequestControllerGetMine(), normaliseMine, {
      sent: [],
      received: [],
    });
  },

  /** The partner accepts (the club then validates) or declines. */
  respond(id: string, accepted: boolean): Promise<PartnerRequestStatusDto> {
    return write(() =>
      partnerRequestControllerRespond({
        path: { id },
        body: { accepted },
      }),
    );
  },

  /** The requester withdraws a request still waiting for an answer. */
  cancel(id: string): Promise<PartnerRequestStatusDto> {
    return write(() => partnerRequestControllerCancel({ path: { id } }));
  },

  /** Requests accepted by the partner, waiting for the club's decision. */
  getClubRequests(): Promise<ClubPartnerRequestDto[]> {
    return read(
      () => clubsControllerGetPartnerRequests(),
      normaliseClubList,
      [],
    );
  },

  /** The club validates (the couple is created) or refuses. */
  validate(id: string, accepted: boolean): Promise<PartnerRequestValidatedDto> {
    return write(() =>
      clubsControllerValidatePartnerRequest({
        path: { id },
        body: { accepted },
      }),
    );
  },
};
