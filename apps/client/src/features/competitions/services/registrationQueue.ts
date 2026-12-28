import NetInfo from "@react-native-community/netinfo";
import axios from "axios";
import { Alert } from "react-native";
import type { ReplayDecision } from "../../../hooks/useOfflineQueue";
import { getSessionOwner } from "../../../api/tokenStore";
import {
  isSessionChanged,
  SessionChangedError,
} from "../../../api/tokenStoreErrors";
import {
  enqueueIfAbsent,
  enqueueMutation,
  requestReplay,
  type EnqueueResult,
  type PendingMutation,
  type SessionCheck,
} from "../../../services/offlineQueueStorage";
import { queryKeys } from "../../../services/queryKeys";
import { formatDiscipline } from "@ffd-connect/shared";
import { createLogger } from "../../../utils/logger";
import {
  currentSessionGeneration,
  isSameSession,
} from "../../../utils/sessionGeneration";
import {
  cancelDeadlineNotificationForCompetition,
  clearDeadlineMarker,
} from "../../../utils/scheduleDeadlineNotification";

/**
 * Offline queue producer for licensee self-registration (#416).
 *
 * Only `POST /competitions/:id/register` and `/unregister` are queued: both
 * are pure API calls (no HelloAsso checkout, no interactive step — the
 * partner name is collected BEFORE the call). Club-side actions
 * (register-member, confirm) are not queued.
 */
const log = createLogger("registrationQueue");

export const REGISTRATION_KIND = "registration";

export type RegistrationAction = "register" | "unregister";

export interface RegistrationTarget {
  competitionId: string;
  eventId: string;
  partnerName?: string;
  /** ISO date — replaying a register after it is dropped client-side. */
  registrationDeadline?: string;
  /** Names for the replay recap (#859); never sent to the API. */
  competitionTitle?: string;
  eventLabel?: string;
}

export type SubmitOutcome<T = unknown> =
  | { status: "sent"; result?: T }
  | { status: "queued" }
  | { status: "collapsed" }
  | { status: "duplicate" };

export const QUEUE_MESSAGES = {
  QUEUED_TITLE: "En attente de réseau",
  QUEUED_REGISTER:
    "Vous êtes hors ligne. Votre inscription sera envoyée automatiquement dès le retour du réseau.",
  QUEUED_UNREGISTER:
    "Vous êtes hors ligne. Votre désinscription sera envoyée automatiquement dès le retour du réseau.",
  COLLAPSED_TITLE: "Action annulée",
  COLLAPSED:
    "L'action en attente de réseau a été annulée : rien ne sera envoyé.",
  DUPLICATE: "Cette action est déjà en attente de réseau.",
  DEADLINE_TITLE: "Inscriptions closes",
  DEADLINE_PASSED:
    "La date limite d'inscription est dépassée : l'inscription hors ligne n'est pas possible.",
  DEADLINE_PASSED_ON_REPLAY:
    "Votre inscription en attente n'a pas été envoyée : la date limite d'inscription est dépassée.",
  REPLAY_REJECTED_TITLE: "Action en attente refusée",
  ALREADY_REGISTERED:
    "Votre inscription en attente n'était pas nécessaire : vous êtes déjà inscrit(e) à cette épreuve.",
  ALREADY_UNREGISTERED:
    "Votre désinscription en attente n'était pas nécessaire : aucune inscription active n'a été trouvée.",
  EVENT_NOT_FOUND:
    "Votre inscription en attente n'a pas été envoyée : l'épreuve n'existe plus.",
  SESSION_EXPIRED:
    "Votre session a expiré : l'action en attente n'a pas été envoyée. Reconnectez-vous puis recommencez.",
  REGISTER_REFUSED: "Votre inscription en attente a été refusée.",
  UNREGISTER_REFUSED: "Votre désinscription en attente a été refusée.",
  REPLAYED_TITLE: "Connexion rétablie",
  REPLAYED_REGISTER: "Votre inscription en attente a bien été envoyée.",
  REPLAYED_UNREGISTER: "Votre désinscription en attente a bien été envoyée.",
  EXHAUSTED_TITLE: "Action en attente abandonnée",
  EXHAUSTED_UNNAMED_EVENT: "Épreuve",
  EXHAUSTED_RETRY_REGISTER:
    "Rien n'a été enregistré : recommencez l'inscription depuis la fiche de la compétition.",
  EXHAUSTED_RETRY_UNREGISTER:
    "Rien n'a été enregistré : recommencez la désinscription depuis la fiche de la compétition.",
  EXHAUSTED_RETRY_NOW_REGISTER:
    "Vous pouvez aussi toucher « Réessayer » pour renvoyer votre inscription maintenant.",
  EXHAUSTED_RETRY_NOW_UNREGISTER:
    "Vous pouvez aussi toucher « Réessayer » pour renvoyer votre désinscription maintenant.",
  EXHAUSTED_RETRY_NOW_MANY:
    "Vous pouvez aussi toucher « Réessayer » pour renvoyer les actions abandonnées maintenant.",
  RETRY_BUTTON: "Réessayer",
  // Not « Plus tard »: the entry is already gone, nothing will retry by itself.
  DISMISS_BUTTON: "Ignorer",
  RECAP_TITLE: "Connexion rétablie",
  RECAP_UNNAMED_EVENT: "Épreuve",
} as const;

/** Short refusal reasons, for the recap of several replays (#859). */
export const REFUSAL_REASONS = {
  DEADLINE_PASSED: "la date limite d'inscription est dépassée",
  SESSION_EXPIRED: "votre session a expiré, reconnectez-vous puis recommencez",
  ALREADY_REGISTERED: "vous étiez déjà inscrit(e)",
  ALREADY_UNREGISTERED: "aucune inscription active n'a été trouvée",
  EVENT_NOT_FOUND: "l'épreuve n'existe plus",
} as const;

/** Why a replay was given up after MAX_REPLAY_ATTEMPTS failures (#874). */
export const EXHAUSTED_REASONS = {
  UNREACHABLE: "le serveur est resté injoignable",
  SERVER_ERROR: "le serveur a répondu par une erreur",
  OVERLOADED: "le serveur était surchargé",
} as const;

/** Thrown before replay when the deadline passed while the phone was offline. */
export class RegistrationDeadlinePassedError extends Error {
  constructor() {
    super("Registration deadline passed");
    this.name = "RegistrationDeadlinePassedError";
  }
}

/** « Latines Samba Adultes C »: names an event in the replay recap. */
export function eventRecapLabel(event: {
  category?: string | null;
  dance?: string | null;
  ageGroup?: string | null;
  level?: string | null;
}): string {
  return [
    formatDiscipline(event.category),
    event.dance,
    event.ageGroup,
    event.level,
  ]
    .map((part) => part?.trim())
    .filter(Boolean)
    .join(" ");
}

export function registrationEndpoint(
  action: RegistrationAction,
  competitionId: string,
): string {
  return `POST /competitions/${competitionId}/${action}`;
}

function collapseKey(competitionId: string, eventId: string): string {
  return `${REGISTRATION_KIND}:${competitionId}:${eventId}`;
}

export function isRegistrationMutation(m: PendingMutation): boolean {
  return m.kind === REGISTRATION_KIND;
}

function actionOf(m: PendingMutation): RegistrationAction {
  return m.meta?.action === "unregister" ? "unregister" : "register";
}

export function isDeadlinePassed(
  deadline: string | undefined,
  now: number = Date.now(),
): boolean {
  if (!deadline) return false;
  const t = new Date(deadline).getTime();
  return !Number.isNaN(t) && t < now;
}

/**
 * Network failure = the request never got an HTTP answer (offline, DNS,
 * timeout, backend still asleep after the global wake gave up). A 4xx/5xx is
 * a server answer and must surface as an error, never be queued.
 */
export function isNetworkError(err: unknown): boolean {
  return (
    axios.isAxiosError(err) && !err.response && err.code !== "ERR_CANCELED"
  );
}

export async function isDeviceOffline(): Promise<boolean> {
  try {
    const state = await NetInfo.fetch();
    return state.isConnected === false || state.isInternetReachable === false;
  } catch {
    return false;
  }
}

function hasPendingFor(
  pending: PendingMutation[],
  competitionId: string,
  eventId: string,
): boolean {
  const key = collapseKey(competitionId, eventId);
  return pending.some((m) => m.collapseKey === key);
}

/**
 * Queues a registration action for `owner` (#902), only if `isCurrent` still
 * holds under the queue lock (see offlineQueueStorage).
 *
 * @throws {SessionChangedError} when the session changed meanwhile.
 */
export function enqueueRegistrationAction(
  action: RegistrationAction,
  target: RegistrationTarget,
  owner?: string | null,
  isCurrent?: SessionCheck,
): Promise<EnqueueResult> {
  const {
    competitionId,
    eventId,
    partnerName,
    registrationDeadline,
    competitionTitle,
    eventLabel,
  } = target;
  const meta: Record<string, string> = { action, competitionId, eventId };
  if (registrationDeadline) meta.registrationDeadline = registrationDeadline;
  if (competitionTitle) meta.competitionTitle = competitionTitle;
  if (eventLabel) meta.eventLabel = eventLabel;
  return enqueueMutation(
    {
      endpoint: registrationEndpoint(action, competitionId),
      // Body must stay DTO-only: the backend runs forbidNonWhitelisted.
      payload:
        action === "register" && partnerName
          ? { eventId, partnerName }
          : { eventId },
      queryKeysToInvalidate: [
        [...queryKeys.registrations.my],
        [...queryKeys.competitions.detail(competitionId)],
      ],
      kind: REGISTRATION_KIND,
      collapseKey: collapseKey(competitionId, eventId),
      meta,
      owner,
    },
    isCurrent,
  );
}

/**
 * Sends a registration action, or queues it when there is no network.
 *
 * - Offline (NetInfo) or an action already pending for the same event →
 *   straight to the queue (collapse/dedupe applies, no doomed request that
 *   would trigger the global wake overlay).
 * - Online → direct call; only a network error falls back to the queue.
 * - Deadline already passed → throws RegistrationDeadlinePassedError
 *   instead of queuing (the caller shows a "requires network" message).
 *
 * Bound to the identity the action started under (#902): `sessionGeneration`
 * is recorded when the user acts, and `send` must stamp its request with it
 * (services/api `sessionConfig`). The awaits before the request (cache
 * cancel, NetInfo) can straddle a login, a logout or either end of a support
 * access: the action is then dropped with a SessionChangedError — never sent
 * with the next account's token, never queued for it.
 */
export async function submitRegistrationAction<T = unknown>(
  action: RegistrationAction,
  target: RegistrationTarget,
  send: () => Promise<T>,
  pending: PendingMutation[],
  sessionGeneration: number = currentSessionGeneration(),
): Promise<SubmitOutcome<T>> {
  const isCurrent = () => isSameSession(sessionGeneration);
  const assertCurrent = () => {
    if (!isCurrent()) throw new SessionChangedError();
  };

  const queue = async (): Promise<SubmitOutcome<T>> => {
    if (action === "register" && isDeadlinePassed(target.registrationDeadline))
      throw new RegistrationDeadlinePassedError();
    assertCurrent();
    const owner = await getSessionOwner();
    // Re-checked under the queue lock: the owner read is async too.
    const result = await enqueueRegistrationAction(
      action,
      target,
      owner,
      isCurrent,
    );
    return { status: result === "enqueued" ? "queued" : result };
  };

  assertCurrent();
  if (
    hasPendingFor(pending, target.competitionId, target.eventId) ||
    (await isDeviceOffline())
  ) {
    return queue();
  }

  assertCurrent();
  try {
    const result = await send();
    return { status: "sent", result };
  } catch (err: unknown) {
    if (!isNetworkError(err)) throw err;
    log.warn(`Network error on ${action}, queuing for replay`);
    return queue();
  }
}

/** Effective pending intent per event of one competition (last entry wins). */
export function getPendingRegistrationActions(
  items: PendingMutation[],
  competitionId: string,
): Record<string, RegistrationAction> {
  const result: Record<string, RegistrationAction> = {};
  for (const m of items) {
    if (!isRegistrationMutation(m)) continue;
    if (m.meta?.competitionId !== competitionId || !m.meta.eventId) continue;
    result[m.meta.eventId] = actionOf(m);
  }
  return result;
}

/**
 * Events the user is registered to, from GET /competitions/user/registrations.
 * Unregistering keeps the row as CANCELLED (history), so it must not count:
 * otherwise the CTA stays « Désinscrire » after a successful unregister
 * (#549). Rows without status (optimistic register) count.
 */
export function activeRegistrationEventIds(
  registrations: readonly { eventId: string; status?: string }[] | undefined,
): string[] {
  return (registrations ?? [])
    .filter((r) => r.status !== "CANCELLED")
    .map((r) => r.eventId);
}

/** Server registrations with the pending (optimistic) actions applied. */
export function applyPendingRegistrations(
  serverEventIds: string[],
  pending: Record<string, RegistrationAction>,
): string[] {
  const ids = new Set(serverEventIds);
  for (const [eventId, action] of Object.entries(pending)) {
    if (action === "register") ids.add(eventId);
    else ids.delete(eventId);
  }
  return [...ids];
}

function serverMessageOf(err: unknown): string | null {
  if (!axios.isAxiosError(err)) return null;
  const data: unknown = err.response?.data;
  if (data === null || typeof data !== "object" || !("message" in data))
    return null;
  const { message } = data;
  if (typeof message === "string" && message.trim()) return message;
  if (Array.isArray(message) && typeof message[0] === "string")
    return message[0];
  return null;
}

function statusOf(err: unknown): number | undefined {
  return axios.isAxiosError(err) ? err.response?.status : undefined;
}

/** The server's own sentence when it refuses a registration, else null. */
export function refusalMessageOf(err: unknown): string | null {
  const status = statusOf(err);
  return status === 400 || status === 403 || status === 409
    ? serverMessageOf(err)
    : null;
}

/** Replay-time guard: dispatch unless the deadline passed meanwhile. */
export function assertReplayable(m: PendingMutation): void {
  if (
    isRegistrationMutation(m) &&
    actionOf(m) === "register" &&
    isDeadlinePassed(m.meta?.registrationDeadline)
  ) {
    throw new RegistrationDeadlinePassedError();
  }
}

/**
 * Classifies a failed registration replay. Network errors, 5xx, 408 and
 * 429 are transient (kept for the next reconnect); every other server answer
 * is final: dropped with a specific message. The UI rolls back by itself
 * (the pending overlay disappears and the engine invalidates the queries).
 */
export function classifyRegistrationReplayError(
  m: PendingMutation,
  err: unknown,
): {
  decision: ReplayDecision;
  message?: string;
  /** Short refusal reason for the recap, when one is known. */
  reason?: string;
} {
  const action = actionOf(m);
  if (err instanceof RegistrationDeadlinePassedError) {
    return {
      decision: "drop",
      message: QUEUE_MESSAGES.DEADLINE_PASSED_ON_REPLAY,
      reason: REFUSAL_REASONS.DEADLINE_PASSED,
    };
  }
  const status = statusOf(err);
  if (
    status === undefined ||
    status >= 500 ||
    status === 408 ||
    status === 429
  ) {
    return { decision: "retry" };
  }
  // 401 reaching us means the silent refresh already failed: the session is
  // over, retrying would only replay under whoever logs in next.
  if (status === 401) {
    return {
      decision: "drop",
      message: QUEUE_MESSAGES.SESSION_EXPIRED,
      reason: REFUSAL_REASONS.SESSION_EXPIRED,
    };
  }
  if (status === 409) {
    if (action === "register") {
      return {
        decision: "drop",
        message: QUEUE_MESSAGES.ALREADY_REGISTERED,
        reason: REFUSAL_REASONS.ALREADY_REGISTERED,
      };
    }
    const serverMessage = serverMessageOf(err);
    return {
      decision: "drop",
      message: serverMessage ?? QUEUE_MESSAGES.UNREGISTER_REFUSED,
      reason: serverMessage ?? undefined,
    };
  }
  if (status === 404) {
    return action === "unregister"
      ? {
          decision: "drop",
          message: QUEUE_MESSAGES.ALREADY_UNREGISTERED,
          reason: REFUSAL_REASONS.ALREADY_UNREGISTERED,
        }
      : {
          decision: "drop",
          message: QUEUE_MESSAGES.EVENT_NOT_FOUND,
          reason: REFUSAL_REASONS.EVENT_NOT_FOUND,
        };
  }
  // 400/403/410/422…: eligibility, club-only mode, and — should the backend
  // start enforcing them — full event / closed registrations. The server
  // message is the most specific thing we can show.
  const fallback =
    action === "register"
      ? QUEUE_MESSAGES.REGISTER_REFUSED
      : QUEUE_MESSAGES.UNREGISTER_REFUSED;
  const serverMessage = serverMessageOf(err);
  return {
    decision: "drop",
    message: serverMessage ? `${fallback}\n${serverMessage}` : fallback,
    reason: serverMessage ?? undefined,
  };
}

/** What one replayed registration action ended with (#859). */
export interface RegistrationReplayOutcome {
  action: RegistrationAction;
  /** "abandoned": given up after MAX_REPLAY_ATTEMPTS transient failures (#874). */
  result: "sent" | "refused" | "abandoned";
  competitionTitle?: string;
  eventLabel?: string;
  /** Refusal or abandon reason, short form (recap only). */
  reason?: string;
  /** The alert shown when this outcome is the only one of its run. */
  alert: { title: string; message: string };
  /**
   * The dropped entry, kept so « Réessayer » can queue it again (#874), with
   * the identity it was dropped under: a retry never crosses a session change.
   */
  retry?: { mutation: PendingMutation; sessionGeneration: number };
}

function outcomeOf(
  m: PendingMutation,
  result: RegistrationReplayOutcome["result"],
  alert: RegistrationReplayOutcome["alert"],
  reason?: string,
): RegistrationReplayOutcome {
  return {
    action: actionOf(m),
    result,
    competitionTitle: m.meta?.competitionTitle,
    eventLabel: m.meta?.eventLabel,
    reason,
    alert,
  };
}

function plural(n: number, singular: string, pluralForm: string): string {
  return `${n} ${n > 1 ? pluralForm : singular}`;
}

/** One recap line: « Open de Lyon — Latines Adultes C : inscription envoyée ». */
function recapLine(o: RegistrationReplayOutcome): string {
  const name =
    [o.competitionTitle, o.eventLabel].filter(Boolean).join(" — ") ||
    QUEUE_MESSAGES.RECAP_UNNAMED_EVENT;
  const what = o.action === "register" ? "inscription" : "désinscription";
  if (o.result === "sent") return `• ${name} : ${what} envoyée`;
  if (o.result === "abandoned") {
    return `• ${name} : ${what} abandonnée. Motif : ${o.reason ?? ""}`;
  }
  return o.reason
    ? `• ${name} : ${what} refusée. Motif : ${o.reason}`
    : `• ${name} : ${what} refusée`;
}

/** The retry hints for the abandoned actions of a recap, once per action. */
function retryHints(outcomes: readonly RegistrationReplayOutcome[]): string[] {
  const abandoned = outcomes.filter((o) => o.result === "abandoned");
  const hints: string[] = [];
  if (abandoned.some((o) => o.action === "register")) {
    hints.push(QUEUE_MESSAGES.EXHAUSTED_RETRY_REGISTER);
  }
  if (abandoned.some((o) => o.action === "unregister")) {
    hints.push(QUEUE_MESSAGES.EXHAUSTED_RETRY_UNREGISTER);
  }
  return hints;
}

/**
 * The alert for a whole replay run (#859). A single outcome keeps its own
 * alert, exactly as before; several are listed in one recap, refusals and
 * abandons (#874) with their reason, then the retry hint of the abandons.
 */
export function buildReplayRecap(
  outcomes: readonly RegistrationReplayOutcome[],
): { title: string; message: string } | null {
  if (outcomes.length === 0) return null;
  if (outcomes.length === 1) return outcomes[0].alert;
  const sent = outcomes.filter((o) => o.result === "sent").length;
  const refused = outcomes.filter((o) => o.result === "refused").length;
  const abandoned = outcomes.length - sent - refused;
  const counts = [
    sent > 0 ? plural(sent, "envoyée", "envoyées") : null,
    refused > 0 ? plural(refused, "refusée", "refusées") : null,
    abandoned > 0 ? plural(abandoned, "abandonnée", "abandonnées") : null,
  ]
    .filter(Boolean)
    .join(", ");
  const header = `${outcomes.length} actions en attente ont été traitées (${counts}) :`;
  return {
    title: QUEUE_MESSAGES.RECAP_TITLE,
    message: [header, ...outcomes.map(recapLine), ...retryHints(outcomes)].join(
      "\n",
    ),
  };
}

/**
 * Outcomes of the replay run in progress; null outside a run, where each
 * outcome is shown on its own (a direct call of the handlers).
 */
let replayBatch: RegistrationReplayOutcome[] | null = null;

/**
 * Queues abandoned registration actions again, with a fresh attempt count
 * (#874), and kicks a replay when the network is there. Skipped:
 * - everything, once the identity has changed since the drop (the queue was
 *   purged at logout; the new account must not inherit the old one's action);
 * - an entry whose event already has a newer pending action: the user acted
 *   again since, and queuing the older intent would collapse the newer one.
 * Returns how many actions were queued again.
 */
type AbandonedRetry = NonNullable<RegistrationReplayOutcome["retry"]>;

/**
 * Whether « Réessayer » can still queue this action: same identity, and for a
 * register, a deadline not passed meanwhile (the normal path refuses to queue
 * those too, see `submitRegistrationAction`).
 */
function isRetryable({ mutation, sessionGeneration }: AbandonedRetry): boolean {
  if (!isSameSession(sessionGeneration)) return false;
  return !(
    actionOf(mutation) === "register" &&
    isDeadlinePassed(mutation.meta?.registrationDeadline)
  );
}

export async function retryAbandonedRegistrations(
  retries: readonly AbandonedRetry[],
): Promise<number> {
  let queued = 0;
  for (const retry of retries) {
    if (!isRetryable(retry)) continue;
    const { mutation, sessionGeneration } = retry;
    let added: boolean;
    try {
      added = await enqueueIfAbsent(
        {
          endpoint: mutation.endpoint,
          payload: mutation.payload,
          queryKeysToInvalidate: mutation.queryKeysToInvalidate,
          kind: mutation.kind,
          collapseKey: mutation.collapseKey,
          meta: mutation.meta,
          owner: mutation.owner,
        },
        // Re-checked under the queue lock (#902).
        () => isSameSession(sessionGeneration),
      );
    } catch (error) {
      if (isSessionChanged(error)) break;
      throw error;
    }
    if (added) queued += 1;
  }
  if (queued > 0) {
    log.info(`Re-queued ${queued} abandoned registration action(s)`);
    requestReplay();
  }
  return queued;
}

/** The « Réessayer » hint, naming what the button sends again. */
function retryNowHint(retries: readonly AbandonedRetry[]): string {
  if (retries.length > 1) return QUEUE_MESSAGES.EXHAUSTED_RETRY_NOW_MANY;
  return actionOf(retries[0].mutation) === "register"
    ? QUEUE_MESSAGES.EXHAUSTED_RETRY_NOW_REGISTER
    : QUEUE_MESSAGES.EXHAUSTED_RETRY_NOW_UNREGISTER;
}

/**
 * Shows an alert, with « Réessayer » (and its hint) when it reports abandoned
 * actions that can still be queued again.
 */
function showAlert(
  alert: { title: string; message: string },
  outcomes: readonly RegistrationReplayOutcome[],
): void {
  const retries = outcomes.flatMap((o) =>
    o.retry && isRetryable(o.retry) ? [o.retry] : [],
  );
  if (retries.length === 0) {
    Alert.alert(alert.title, alert.message);
    return;
  }
  const message = `${alert.message}\n${retryNowHint(retries)}`;
  Alert.alert(alert.title, message, [
    { text: QUEUE_MESSAGES.DISMISS_BUTTON, style: "cancel" },
    {
      text: QUEUE_MESSAGES.RETRY_BUTTON,
      onPress: () => {
        retryAbandonedRegistrations(retries).catch((err: unknown) => {
          log.error("retryAbandonedRegistrations failed", err);
        });
      },
    },
  ]);
}

function report(outcome: RegistrationReplayOutcome): void {
  if (replayBatch) {
    replayBatch.push(outcome);
    return;
  }
  showAlert(outcome.alert, [outcome]);
}

/** `onReplayBatchStart` for the engine. */
export function beginRegistrationReplayBatch(): void {
  replayBatch = [];
}

/** `onReplayBatchEnd` for the engine: one alert for the whole run. */
export function endRegistrationReplayBatch(): void {
  const outcomes = replayBatch ?? [];
  replayBatch = null;
  const recap = buildReplayRecap(outcomes);
  if (recap) showAlert(recap, outcomes);
}

/** `onReplayError` for the engine; `undefined` for non-registration items. */
export function handleRegistrationReplayError(
  m: PendingMutation,
  err: unknown,
): ReplayDecision | undefined {
  if (!isRegistrationMutation(m)) return undefined;
  const { decision, message, reason } = classifyRegistrationReplayError(m, err);
  if (decision === "drop" && message) {
    report(
      outcomeOf(
        m,
        "refused",
        { title: QUEUE_MESSAGES.REPLAY_REJECTED_TITLE, message },
        reason,
      ),
    );
  }
  return decision;
}

function exhaustedReasonOf(err: unknown): string {
  const status = statusOf(err);
  if (status === 429) return EXHAUSTED_REASONS.OVERLOADED;
  if (status !== undefined && status >= 500) {
    return EXHAUSTED_REASONS.SERVER_ERROR;
  }
  // No HTTP answer, or a 408: the request never got through.
  return EXHAUSTED_REASONS.UNREACHABLE;
}

/** « le serveur est resté injoignable malgré plusieurs tentatives ». */
function exhaustedReasonText(err: unknown): string {
  // No count here: MAX_REPLAY_ATTEMPTS lives in the engine, and importing a
  // value from it would close a require cycle through queryClient.tsx.
  return `${exhaustedReasonOf(err)} malgré plusieurs tentatives`;
}

/**
 * The alert for a registration action the engine gave up on (#874). Names
 * come from the entry's metadata (competition title and event label, stored
 * at enqueue time since #859); without them the wording stays generic.
 */
export function buildExhaustedAlert(
  m: PendingMutation,
  err: unknown,
): { title: string; message: string } {
  const action = actionOf(m);
  const what = action === "register" ? "inscription" : "désinscription";
  const name =
    [m.meta?.competitionTitle, m.meta?.eventLabel]
      .filter(Boolean)
      .join(" — ") || QUEUE_MESSAGES.EXHAUSTED_UNNAMED_EVENT;
  const reason = exhaustedReasonText(err);
  return {
    title: QUEUE_MESSAGES.EXHAUSTED_TITLE,
    message: [
      `Votre ${what} en attente n'a pas pu être envoyée :`,
      `• ${name} : ${what} abandonnée. Motif : ${reason}`,
      action === "register"
        ? QUEUE_MESSAGES.EXHAUSTED_RETRY_REGISTER
        : QUEUE_MESSAGES.EXHAUSTED_RETRY_UNREGISTER,
    ].join("\n"),
  };
}

/**
 * `onReplayExhausted` for the engine (#874): the entry has been dropped after
 * MAX_REPLAY_ATTEMPTS transient failures. Without this the registration
 * vanished silently and the dancer believed they were registered. Inside a
 * replay run it joins the run's single recap; outside one it is shown alone.
 */
export function handleRegistrationReplayExhausted(
  m: PendingMutation,
  err: unknown,
): void {
  if (!isRegistrationMutation(m)) return;
  log.warn(`Registration ${actionOf(m)} abandoned after replays`);
  report({
    ...outcomeOf(
      m,
      "abandoned",
      buildExhaustedAlert(m, err),
      exhaustedReasonText(err),
    ),
    retry: { mutation: m, sessionGeneration: currentSessionGeneration() },
  });
}

/** `onReplaySuccess` for the engine: mirrors the online success side effects. */
export function handleRegistrationReplaySuccess(m: PendingMutation): void {
  if (!isRegistrationMutation(m)) return;
  const competitionId = m.meta?.competitionId;
  const action = actionOf(m);
  if (competitionId) {
    if (action === "register")
      void cancelDeadlineNotificationForCompetition(competitionId);
    else void clearDeadlineMarker(competitionId);
  }
  report(
    outcomeOf(m, "sent", {
      title: QUEUE_MESSAGES.REPLAYED_TITLE,
      message:
        action === "register"
          ? QUEUE_MESSAGES.REPLAYED_REGISTER
          : QUEUE_MESSAGES.REPLAYED_UNREGISTER,
    }),
  );
}
