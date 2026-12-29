import { RootStackParamList } from "../../../navigation/types";

/**
 * Destination d'une notification, déduite de sa charge utile.
 *
 * UN SEUL endroit lit la charge utile, pour deux points d'entrée : le tap sur
 * une carte du centre de notifications, et le tap sur la push système. Sans ça,
 * les deux chemins divergeraient — on l'a déjà vu, le second ne menait
 * nulle part pendant que le premier fonctionnait.
 *
 * `data` est un `Json?` rempli par le producteur côté serveur : de forme libre,
 * potentiellement inconnue d'un client plus ancien. Ce qu'on ne reconnaît pas
 * renvoie `null`, et c'est à l'appelant de décider ce qu'il en fait.
 */
export type NotificationTarget = {
  readonly [K in keyof RootStackParamList]: {
    readonly screen: K;
    readonly params: RootStackParamList[K];
  };
}[keyof RootStackParamList];

/** Lit une chaîne non vide dans une charge utile de forme inconnue. */
const stringField = (data: unknown, key: string): string | null => {
  if (typeof data !== "object" || data === null) return null;
  const raw = (data as Record<string, unknown>)[key];
  return typeof raw === "string" && raw.length > 0 ? raw : null;
};

/**
 * Destination reconnue, ou `null` si la charge utile n'en désigne aucune.
 *
 * `null` n'est pas un échec : une notification de test, un signalement de
 * musique ou un partenariat ne pointent vers aucun écran — il n'y a rien à
 * ouvrir. Les deux appelants en tirent des conclusions différentes, à dessein :
 * l'écran ne bouge pas, la push ouvre le centre de notifications.
 */
export function notificationTargetOf(data: unknown): NotificationTarget | null {
  // Decision on MY licence renewal (#269): the renewal screen shows its
  // outcome. The administrators' LICENSE_RENEWAL_TO_REVIEW has no mobile
  // screen (moderation lives in the back-office): it falls through to null.
  if (stringField(data, "type") === "LICENSE_RENEWAL_DECISION") {
    return { screen: "LicenseRenewal", params: undefined };
  }
  // Decision on the proof of MY licence (#987), a licence withdrawn included.
  // The administrators' LICENSE_CLAIM_TO_REVIEW falls through to null.
  if (stringField(data, "type") === "LICENSE_CLAIM_DECISION") {
    return { screen: "LicenseClaim", params: undefined };
  }
  // Refund owed by the organising club (#516): its list of refunds due,
  // rather than the competition the payment was for.
  if (stringField(data, "type") === "club_payment_refund_owed") {
    return { screen: "ClubRefundsDue", params: undefined };
  }
  // Couple requests (#875): the club validates them on its couples screen;
  // every other step (received, accepted, declined, validated, refused by the
  // club) is answered or followed from the dancer's Career tab.
  const type = stringField(data, "type");
  if (type === "partner_request_to_validate") {
    return { screen: "ClubCouples", params: undefined };
  }
  if (type?.startsWith("partner_request_")) {
    return { screen: "Main", params: { screen: "Career" } };
  }
  // Partner search (#8): a match or a message opens its conversation, a
  // decision on a photo my own profile.
  if (type === "PARTNER_SEARCH") {
    const matchId = stringField(data, "matchId");
    return matchId
      ? { screen: "PartnerConversation", params: { matchId } }
      : { screen: "PartnerSearchMe", params: undefined };
  }
  const competitionId = stringField(data, "competitionId");
  if (competitionId) {
    return { screen: "CompetitionDetail", params: { competitionId } };
  }
  return null;
}
