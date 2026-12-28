import type {
  PartnerSearchGoal,
  PartnerSearchOwnProfileDto,
  PartnerSearchRole,
  PartnerSearchStyle,
  SavePartnerSearchProfileDto,
} from "../../../services/api/partner-search-api";
import {
  MAX_HEIGHT_CM,
  MIN_HEIGHT_CM,
  type PartnerSearchRegion,
} from "./partnerSearchCopy";

/** The form as typed: heights are text, unanswered choices are null. */
export interface ProfileForm {
  visible: boolean;
  styles: PartnerSearchStyle[];
  danceRole: PartnerSearchRole | null;
  seekingRole: PartnerSearchRole | null;
  goal: PartnerSearchGoal | null;
  height: string;
  minHeight: string;
  maxHeight: string;
  region: PartnerSearchRegion | null;
  about: string;
}

const text = (cm: number | null | undefined) => (cm ? String(cm) : "");

export const toForm = (
  profile: PartnerSearchOwnProfileDto | null,
): ProfileForm => ({
  visible: profile?.visible ?? true,
  styles: profile?.styles ?? [],
  danceRole: profile?.danceRole ?? null,
  seekingRole: profile?.seekingRole ?? null,
  goal: profile?.goal ?? null,
  height: text(profile?.heightCm),
  minHeight: text(profile?.minHeightCm),
  maxHeight: text(profile?.maxHeightCm),
  region: (profile?.region as PartnerSearchRegion | undefined) ?? null,
  about: profile?.about ?? "",
});

/** « 170 », « 1,70 » and « 1.70 m » are the same height; NaN if unreadable. */
export function parseHeight(value: string): number {
  const cleaned = value
    .toLowerCase()
    .replace(/\s|cm|m/g, "")
    .replace(",", ".");
  if (!/^\d+(\.\d+)?$/.test(cleaned)) return NaN;
  const height = Number(cleaned);
  return Math.round(height < 3 ? height * 100 : height);
}

const inRange = (cm: number) => cm >= MIN_HEIGHT_CM && cm <= MAX_HEIGHT_CM;

/** What the server expects, or what is missing, in words. */
export function toBody(
  form: ProfileForm,
): { body: SavePartnerSearchProfileDto } | { problem: string } {
  const { danceRole, seekingRole, goal, region } = form;
  if (form.styles.length === 0) {
    return { problem: "Choisissez au moins une danse." };
  }
  if (!danceRole) return { problem: "Indiquez votre rôle." };
  if (!seekingRole) return { problem: "Indiquez qui vous cherchez." };
  if (!goal) return { problem: "Indiquez votre objectif." };
  const heightCm = parseHeight(form.height);
  if (!inRange(heightCm)) {
    return {
      problem: "Indiquez votre taille en centimètres, par exemple 170.",
    };
  }
  const bound = (value: string) => (value.trim() ? parseHeight(value) : null);
  const minHeightCm = bound(form.minHeight);
  const maxHeightCm = bound(form.maxHeight);
  if (
    (minHeightCm !== null && !inRange(minHeightCm)) ||
    (maxHeightCm !== null && !inRange(maxHeightCm))
  ) {
    return {
      problem:
        "Indiquez la taille recherchée en centimètres, ou laissez les cases vides.",
    };
  }
  if (
    minHeightCm !== null &&
    maxHeightCm !== null &&
    minHeightCm > maxHeightCm
  ) {
    return { problem: "La taille minimale dépasse la taille maximale." };
  }
  if (!region) return { problem: "Choisissez votre région." };
  return {
    body: {
      visible: form.visible,
      styles: form.styles,
      danceRole,
      seekingRole,
      goal,
      heightCm,
      minHeightCm,
      maxHeightCm,
      region,
      about: form.about.trim() || null,
    },
  };
}
