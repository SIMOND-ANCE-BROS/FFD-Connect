import axios from "axios";

/**
 * A 400 whose `message` is one text: a sentence the backend wrote for the user
 * (weak password, expired licence, dead reset link). A malformed request comes
 * back with a LIST of messages instead, and stays a bug to report.
 */
export function isFormRefusal(error: unknown): boolean {
  if (!axios.isAxiosError(error) || error.response?.status !== 400) {
    return false;
  }
  const data = error.response.data as { message?: unknown } | undefined;
  return typeof data?.message === "string";
}

/**
 * A failure AuthService already reported, with the route and status of the
 * request: only its message is left to show.
 */
export class ReportedError extends Error {
  override name = "ReportedError";
}
