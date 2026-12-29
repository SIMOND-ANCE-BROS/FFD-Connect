import type { CareerRegistration } from "../../../services/BackendService";
import { theme } from "../../../theme";

/** A cancelled competition wins over a confirmed registration (#1500). */
export function shownRegistrationStatus(
  registration: Pick<CareerRegistration, "status" | "competition">,
): string {
  return registration.competition.status === "CANCELLED"
    ? "CANCELLED"
    : registration.status;
}

/** Status for a screen reader: says what was cancelled. */
export function spokenRegistrationStatus(
  registration: Pick<CareerRegistration, "status" | "competition">,
): string {
  return registration.competition.status === "CANCELLED"
    ? "compétition annulée"
    : `inscription ${registrationStatusLabel(registration.status).toLowerCase()}`;
}

// Fills under white captions: deep tones keep them AA in both themes
// (#4CAF50 was 2.8:1, #FF9800 2.2:1, the greys about 2.7:1).
export function registrationStatusColor(status: string): string {
  if (status === "CONFIRMED") return theme.colors.successDeep;
  if (status === "PENDING") return theme.colors.warningDeep;
  return theme.colors.slate600;
}

export function registrationStatusLabel(status: string): string {
  if (status === "CONFIRMED") return "Confirmée";
  if (status === "PENDING") return "En attente";
  if (status === "CANCELLED") return "Annulée";
  return status;
}
