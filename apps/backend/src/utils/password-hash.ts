import * as bcrypt from "bcrypt";

/**
 * bcrypt, one computation at a time (#1336).
 *
 * A hash costs ~270 ms of CPU on a libuv thread. libuv runs four of them at
 * once, and the replica has a single vCPU: during a burst of logins they took
 * most of the CPU and every other request waited seconds for the event loop.
 * One at a time leaves the event loop its share. The number of logins per second
 * stays the same: the CPU is the limit, the surplus waits here instead.
 */
let last: Promise<unknown> = Promise.resolve();

function inTurn<T>(compute: () => Promise<T>): Promise<T> {
  const result = last.then(compute);
  // A failed computation must not fail the next ones.
  last = result.catch(() => undefined);
  return result;
}

export function hashPassword(
  password: string,
  rounds: number,
): Promise<string> {
  return inTurn(() => bcrypt.hash(password, rounds));
}

export function verifyPassword(
  password: string,
  hash: string,
): Promise<boolean> {
  return inTurn(() => bcrypt.compare(password, hash));
}
