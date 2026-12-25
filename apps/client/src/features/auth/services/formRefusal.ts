import axios from "axios";
import { HttpError } from "../../../utils/httpInterceptor";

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
 * The error shown to the user in place of the axios one. It keeps the status,
 * and a refusal carries a `code` (see `isExpectedServerRefusal`), so that the
 * caller can tell a refused form from a failure.
 */
export function formError(cause: unknown, message: string): Error {
  const status = axios.isAxiosError(cause) ? cause.response?.status : undefined;
  if (status === undefined) return new Error(message);
  return new HttpError(
    status,
    "Form refused",
    null,
    message,
    isFormRefusal(cause) ? { code: "FORM_REFUSED" } : {},
  );
}
