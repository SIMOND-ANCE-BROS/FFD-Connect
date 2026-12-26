/**
 * Titles of the settings sub-pages. « Confidentialité et données » is quoted
 * by the legal texts (legalContent.ts, docs/legal): never rename it alone.
 */
export const SETTINGS_PAGE_TITLES = {
  notifications: "Notifications",
  display: "Affichage",
  club: "Réglages du club",
  privacy: "Confidentialité et données",
  about: "À propos de l'app",
} as const;

export type SettingsPageId = keyof typeof SETTINGS_PAGE_TITLES;
