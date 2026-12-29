/**
 * Version of the privacy policy announced in the app (#734).
 *
 * DISTINCT from the CGU version (`CGU_VERSION` client-side,
 * `PARENTAL_CONSENT_CGU_VERSION` here): this one is INFORMATION, not consent.
 * Bumping it shows each signed-in user a non-blocking notice once, with a link
 * to the policy; it never asks anyone to accept anything again and never
 * touches the proof of a parent's agreement.
 *
 * When to bump it — a SUBSTANTIAL change (policy §11): a new category of data
 * or purpose, a new processor or recipient, a longer retention period, a new
 * transfer outside the EU, a change to how rights are exercised or to what the
 * GDPR export contains. Not for wording, typos or layout. Procedure:
 * docs/exploitation/politique-confidentialite-versions.md.
 *
 * Format: the policy's "last updated" date (YYYY-MM-DD) of the announced
 * version. 2026-10-17: export contents and support access (#387, #733,
 * #759, #760, #761). 2026-10-18: competition results imported from a
 * TopTurnier export, uploaded or temporarily read from its public results
 * page, and linked by bib number (#786, #787). 2026-11-03: the CGU
 * acceptance (version and date) kept with the account and in the export (#894).
 * 2026-11-08: what the Face ID / Touch ID lock keeps on the phone and until
 * when, session revoked at logout, push token deletion no longer "immediate"
 * (#942, #943). 2026-11-17: licence of a deleted account marked released
 * (date kept with the licence) and, with the licence-number fingerprint,
 * used to refuse a new registration without support verification (#897).
 * 2026-12-18: couple requests by licence number (recipients, retention,
 * export of the requests sent and received, #875). 2026-12-23: rankings of
 * the WDSF, minors included, read from its API (#1186). 2026-12-24: season
 * memberships of a club, shown to its managers, minors included (#647), and
 * announcements of a club to its members (#646). 2026-12-25: photo of the
 * licence attestation, read automatically or by an administrator (#987).
 * 2026-12-26: reports sent from the app copied to a private GitHub repository,
 * without their author (#1390). 2026-12-28: partner search between adult
 * licensees: profile, photos, messages and reports (#8).
 */
export const PRIVACY_POLICY_VERSION = "2026-12-28";

/** Shape accepted for a version in an acknowledgement. */
export const PRIVACY_POLICY_VERSION_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
