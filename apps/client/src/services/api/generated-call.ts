import { ERROR_MESSAGES } from "../../constants/errorMessages";

/** What a function of the generated client resolves to. */
export type GeneratedResult<T> = {
  data?: T;
  error?: unknown;
  response?: { status: number };
};

/** These refusals carry a French message written for the user. */
const SERVER_EXPLAINED = new Set([400, 403, 404, 409]);

function messageOf({ error, response }: GeneratedResult<unknown>): string {
  if (!response) return ERROR_MESSAGES.NETWORK_ERROR;
  if (response.status === 429) return ERROR_MESSAGES.TOO_MANY_REQUESTS;
  const message = (error as { message?: unknown } | null | undefined)?.message;
  return SERVER_EXPLAINED.has(response.status) && typeof message === "string"
    ? message
    : ERROR_MESSAGES.OPERATION_FAILED;
}

/** Runs a call, or throws an Error whose message can be shown to the user. */
export async function run<T>(
  call: () => Promise<GeneratedResult<T>>,
): Promise<T | undefined> {
  let result: GeneratedResult<T>;
  try {
    result = await call();
  } catch {
    throw new Error(ERROR_MESSAGES.NETWORK_ERROR);
  }
  if (result.error !== undefined) throw new Error(messageOf(result));
  return result.data;
}

/** Same, for a call whose success always has a body. */
export async function runWithBody<T>(
  call: () => Promise<GeneratedResult<T>>,
): Promise<T> {
  const data = await run(call);
  if (data === undefined) throw new Error(ERROR_MESSAGES.OPERATION_FAILED);
  return data;
}
