/** Set on the message of every error thrown by Expo's `fetch`. */
const EXPO_FETCH_PREFIX = "fetch failed:";

/**
 * Gives Expo's `fetch` (SDK 58) the errors of the standard one (#1244): an
 * interrupted request is an `AbortError`, a request without answer a
 * `TypeError`. Expo throws a plain `Error` for both, so a cancelled request
 * woke the backend and a timeout was not recognised.
 *
 * Installed before the wake wrapper, which tells the two apart.
 */
export function installStandardFetchErrors(): void {
  const original = globalThis.fetch.bind(globalThis);
  globalThis.fetch = async (
    input: RequestInfo | URL,
    init?: RequestInit,
  ): Promise<Response> => {
    try {
      return await original(input, init);
    } catch (error) {
      const message = error instanceof Error ? error.message : "";
      if (!message.startsWith(EXPO_FETCH_PREFIX)) throw error;
      const signal =
        init?.signal ?? (input instanceof Request ? input.signal : null);
      if (signal?.aborted) {
        const aborted = new Error("The operation was aborted.");
        aborted.name = "AbortError";
        throw aborted;
      }
      throw new TypeError(message);
    }
  };
}
