/** French regions, the finest place a profile ever shows (#8). */
export const PARTNER_SEARCH_REGIONS = [
  "Auvergne-Rhône-Alpes",
  "Bourgogne-Franche-Comté",
  "Bretagne",
  "Centre-Val de Loire",
  "Corse",
  "Grand Est",
  "Hauts-de-France",
  "Île-de-France",
  "Normandie",
  "Nouvelle-Aquitaine",
  "Occitanie",
  "Pays de la Loire",
  "Provence-Alpes-Côte d'Azur",
  "Guadeloupe",
  "Guyane",
  "La Réunion",
  "Martinique",
  "Mayotte",
] as const;
export type PartnerSearchRegion = (typeof PARTNER_SEARCH_REGIONS)[number];

export const PARTNER_SEARCH_MIN_HEIGHT_CM = 120;
export const PARTNER_SEARCH_MAX_HEIGHT_CM = 230;
export const PARTNER_SEARCH_ABOUT_MAX = 300;
export const PARTNER_SEARCH_MESSAGE_MAX = 1000;
export const PARTNER_SEARCH_COMMENT_MAX = 500;
export const PARTNER_SEARCH_MAX_PHOTOS = 3;
export const PARTNER_SEARCH_PAGE = 20;
export const PARTNER_SEARCH_MESSAGES_PAGE = 50;
/** Messages copied into a report. */
export const PARTNER_SEARCH_REPORT_MESSAGES = 30;

/** A passed profile comes back after this long: people change. */
export const PARTNER_SEARCH_PASS_DAYS = 30;
/** A conversation is erased this long after its last message. */
export const PARTNER_SEARCH_CONVERSATION_RETENTION_DAYS = 365;
/** A decided report is erased this long after the decision. */
export const PARTNER_SEARCH_REPORT_RETENTION_DAYS = 365;
/** A conversation left by one of the two is erased this long after. */
export const PARTNER_SEARCH_CLOSED_RETENTION_DAYS = 30;
/** A refused photo stays listed (without its file) this long. */
export const PARTNER_SEARCH_REJECTED_PHOTO_DAYS = 30;
