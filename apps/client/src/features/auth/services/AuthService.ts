import AsyncStorage from "@react-native-async-storage/async-storage";
import axios from "axios";
import api from "../../../services/api";
import {
  setDeletedAccountSessionHandler,
  waitForPendingRefresh,
} from "../../../api/sessionRefresh";
import {
  clearImpersonationBackupTokens,
  clearTokens,
  getImpersonationBackupRefreshToken,
  getTokens,
  restoreFromImpersonation,
  setImpersonationBackupTokens,
  setTokens,
  switchToImpersonation,
  // Sauvegarde de la session admin pendant une impersonation (#545).
  IMPERSONATION_BACKUP_KEY,
  type Tokens,
} from "../../../api/tokenStore";
import { isTokenStoreUnavailable } from "../../../api/tokenStoreErrors";
import { isWrongPasswordRefusal } from "../../../api/wrongPassword";
import {
  devicePreferencesOf,
  loggedOutConfigOf,
  withoutAccountData,
} from "./accountData";
import { isFormRefusal, ReportedError } from "./formRefusal";
import { clearLicenseSnapshot } from "../../license/utils/licenseSnapshot";
import { runSessionEndCleanups } from "../../../services/sessionCleanup";
import { subjectOf } from "../../../utils/jwtSubject";
import {
  forgetRestoreKeyInBackground,
  revokeRefreshTokenInBackground,
} from "./refreshTokenRevocation";
import { supportsRestoreKey } from "./restoreKey";
import {
  deleteLocalPushToken,
  registerDeviceTokenForPush,
  unregisterDeviceTokenForPush,
} from "../../settings/services/pushRegistration";
import { forgetCguAcceptance } from "../../legal/cguConsent";
import { deleteAccountImages } from "../../settings/services/accountImages";
import { deleteFavoriteDownloads } from "../../player/services/TrackOfflineService";
import { clearCompetitionPresets } from "../../../stores/competitionPresets.store";
import { clearAllDeadlineReminders } from "../../../utils/scheduleDeadlineNotification";
import { HttpError } from "../../../utils/httpInterceptor";
import { createLogger } from "../../../utils/logger";
import { usage } from "../../../services/analytics/usage";
import type { UsersControllerGetProfileResponse } from "../../../api/generated/types.gen";

const logger = createLogger("AuthService");

const AUTH_KEY = "auth_config";

/**
 * Rôles utilisateur côté client.
 *
 * Correspondance métier (voir docs/regles-metier/roles.md) :
 * - Licencié (pratiquant avec licence FFD) → LICENSEE
 * - Structure / Club (représentant d’un club) → CLUB
 * - Staff (membre FFD, peut organiser des événements) → STAFF
 *
 * Backend (Prisma UserRole) : LICENSEE, CLUB, STAFF, ADMIN
 * Côté client uniquement : GUEST (invité), STAFF (UX scanner / organisateur FFD)
 */
export type UserRole = "LICENSEE" | "CLUB" | "STAFF" | "ADMIN" | "GUEST";

// ... (keep imports)

export type RegistrationPolicy =
  | "CLUB_ONLY"
  | "MEMBER_VALIDATION"
  | "MEMBER_AUTO";

export interface AuthConfig {
  isLoggedIn: boolean;
  authToken?: string;
  /** Refresh token (30 j) pour le refresh silencieux de l'access token. */
  refreshToken?: string;
  /** Active space (lot 1c): drives the tabs and each screen's variant. */
  role: UserRole;
  /** Every role of the account. Missing on old configs: falls back to [role]. */
  roles?: UserRole[];
  /** Main role of the account, the default space. */
  mainRole?: UserRole;
  /** Account of the last session, kept across logout (space memory). */
  lastUser?: string;
  /** Space of the last session, reopened at the next login of `lastUser`. */
  lastSpace?: UserRole;
  /**
   * Opaque id of the account of the last session, kept across logout: the
   * next login compares it with its own to keep or drop the local profile
   * (#940). Missing on configs written before #940.
   */
  lastUserId?: string;
  isGuest?: boolean;
  /** Account handed to the store reviewers (#212): no usage measurement (lot 5). */
  isStoreReview?: boolean;
  username?: string;
  /** Opaque internal user id: the only identifier sent to Sentry (#593). */
  userId?: string;
  clubName?: string;
  biometricsEnabled?: boolean;
  licensePhotoUri?: string;

  // Preferences
  animationsEnabled?: boolean;
  appTheme?: "light" | "dark" | "system";

  // Library
  defaultLibraryFilter?: "default" | "style" | "likes";

  // Competitions
  defaultCompetitionScope?: "all" | "registrant";
  /** "ALL": saved by a version that still had the « Tout » tab (#1205). */
  defaultCompetitionStatus?: "UPCOMING" | "LIVE" | "PAST" | "ALL";

  // Dancer Profile
  ageGroup?: string;
  level?: string;
  category?: string;
  passportLevelLatin?: string | null;
  passportLevelStandard?: string | null;
  hasWdsfLicense?: boolean;

  // Organizer Specific
  registrationPolicy?: RegistrationPolicy;
  clubLogoUri?: string;

  // Club dashboard preferences (per user, JSON stringified config)
  clubDashboardConfig?: string;

  lastLoginDate?: string;

  /** Session d'impersonation en cours (#545) : on agit « en tant que » un tiers. */
  impersonating?: boolean;
  /** Nom affiché de la cible impersonnée (pour le bandeau). */
  impersonatedName?: string;
}

export interface UserProfile {
  id: string;
  email: string;
  firstName: string;
  lastName: string;
  role: UserRole;
  /** Every role of the account; absent on an older backend. */
  roles?: UserRole[];
  clubName?: string;
  birthDate?: string;
  category?: string | null;
  ageGroup?: string | null;
  /** Competition level in Latin; absent on an older backend. */
  competitionLevelLatin?: string | null;
  /** Competition level in Standard; absent on an older backend. */
  competitionLevelStandard?: string | null;
  passportLevelLatin?: string | null;
  passportLevelStandard?: string | null;
  license?: {
    number: string;
    validUntil: string;
    type?: string;
    /** QR signé par le serveur (#168) — absent/null si backend ancien ou signature désactivée. */
    qrCode?: string | null;
    /** Server can issue the Apple Wallet pass (#163) — absent on an older backend. */
    appleWalletAvailable?: boolean;
    /** Same for Google Wallet, adults only (#166). */
    googleWalletAvailable?: boolean;
  } | null;
  wdsf?: {
    min: string;
    nationality?: string | null;
    licenseType?: string | null;
    ageGroup?: string | null;
    expiresOn?: string | null;
    /**
     * National federation of the holder, read from WDSF by the server (never
     * "WDSF"). Null when unknown, absent on an older backend.
     */
    federation?: string | null;
  } | null;
  /**
   * Account handed to the App Store / Google Play reviewers (#212): it may
   * not impersonate anyone. Absent on an older backend.
   */
  isStoreReview?: UsersControllerGetProfileResponse["isStoreReview"];
}

export interface WdsfVerifyResponse {
  firstName: string;
  lastName: string;
  licenseNumber: string;
  type: string;
  structure: string;
  validUntil: string;
  birthDate: string;
  country?: string;
  status: string;
  ageGroup?: string;
  partnerName?: string;
  partnerAgeGroup?: string;
  photoUrl?: string;
}

interface ApiErrorData {
  message?: string;
  errors?: string[];
}

interface LoginResponseUser {
  id: string;
  role: UserRole;
  roles?: UserRole[];
  clubName?: string;
  category?: string;
  ageGroup?: string;
  passportLevelLatin?: string | null;
  passportLevelStandard?: string | null;
  email: string;
}

export interface LoginResponse {
  access_token: string;
  refresh_token: string;
  user: LoginResponseUser;
}

/** Which space to open: the previous one of the same account if still held, else the main role. */
export function resolveSpace(o: {
  previousSpace?: UserRole;
  previousUser?: string;
  user: string;
  mainRole: UserRole;
  roles: UserRole[];
}): UserRole {
  return o.previousUser === o.user &&
    o.previousSpace &&
    o.roles.includes(o.previousSpace)
    ? o.previousSpace
    : o.mainRole;
}

const rolesFrom = (u: { role: UserRole; roles?: UserRole[] }): UserRole[] =>
  u.roles?.length ? u.roles : [u.role];

/**
 * The session `resolveSpace` compares with: the current one while logged in,
 * else the one logout kept in `lastUser` / `lastSpace`.
 */
export function previousSession(c: AuthConfig): {
  previousUser?: string;
  previousSpace?: UserRole;
} {
  return c.username
    ? { previousUser: c.username, previousSpace: c.role }
    : { previousUser: c.lastUser, previousSpace: c.lastSpace };
}

const sameRoles = (a: readonly UserRole[] | undefined, b: UserRole[]) =>
  !!a && a.length === b.length && a.every((r, i) => r === b[i]);

/** The preferences part of a config: what may live in AsyncStorage. */
function withoutTokens<T extends Partial<AuthConfig>>(config: T): T {
  const prefs = { ...config };
  delete prefs.authToken;
  delete prefs.refreshToken;
  return prefs;
}

/**
 * Moves a pre-#591 impersonation backup out of plaintext: its tokens go to
 * SecureStore, the AsyncStorage blob keeps the preferences only. The blob is
 * rewritten only once the tokens are safely stored (a locked keychain at a
 * background launch leaves it for the next attempt). An unparsable blob is
 * dropped: it may hold tokens and can never be restored anyway.
 */
async function migrateImpersonationBackup(): Promise<void> {
  const json = await AsyncStorage.getItem(IMPERSONATION_BACKUP_KEY);
  if (!json) return;
  let backup: Partial<AuthConfig>;
  try {
    backup = JSON.parse(json) as Partial<AuthConfig>;
  } catch {
    await AsyncStorage.removeItem(IMPERSONATION_BACKUP_KEY);
    return;
  }
  if (!("authToken" in backup) && !("refreshToken" in backup)) return;
  const asToken = (v: unknown) => (typeof v === "string" ? v : undefined);
  await setImpersonationBackupTokens({
    authToken: asToken(backup.authToken),
    refreshToken: asToken(backup.refreshToken),
  });
  await AsyncStorage.setItem(
    IMPERSONATION_BACKUP_KEY,
    JSON.stringify(withoutTokens(backup)),
  );
}

/**
 * The admin's refresh token set aside by an impersonation, or undefined when
 * there is none or it is unreadable (a logout never fails on it).
 */
async function readImpersonationBackupRefreshToken(): Promise<
  string | undefined
> {
  try {
    return await getImpersonationBackupRefreshToken();
  } catch (error) {
    logger.error("Failed to read the impersonation backup token", error);
    return undefined;
  }
}

/**
 * The live session's refresh token, read from the token store at the moment
 * it is needed (a refresh may have rotated it); `fallback` when unreadable.
 */
async function liveRefreshToken(
  fallback: string | undefined,
): Promise<string | undefined> {
  try {
    return (await getTokens()).refreshToken;
  } catch {
    return fallback;
  }
}

/**
 * Revokes on the server the admin's refresh token an impersonation set aside
 * (#942), before a new session drops it. Never throws.
 */
async function revokeImpersonationBackup(): Promise<void> {
  revokeRefreshTokenInBackground(await readImpersonationBackupRefreshToken());
}

/** Drops both halves of the impersonation backup. */
async function clearImpersonationBackup(): Promise<void> {
  await Promise.all([
    AsyncStorage.removeItem(IMPERSONATION_BACKUP_KEY),
    clearImpersonationBackupTokens(),
  ]);
}

/** Same, best-effort: a session start/end never fails on it. */
async function dropImpersonationBackup(): Promise<void> {
  try {
    await clearImpersonationBackup();
  } catch (error) {
    logger.error("Failed to clear the impersonation backup", error);
  }
}

/**
 * The admin's preferences set aside by an impersonation, or null when there is
 * none or it is unreadable.
 */
async function readImpersonationBackupPrefs(): Promise<AuthConfig | null> {
  try {
    const json = await AsyncStorage.getItem(IMPERSONATION_BACKUP_KEY);
    return json ? (JSON.parse(json) as AuthConfig) : null;
  } catch {
    return null;
  }
}

/** saveAuthConfig's body, throwing: for the impersonation switches. */
async function writeAuthConfig(config: AuthConfig): Promise<void> {
  await AsyncStorage.setItem(AUTH_KEY, JSON.stringify(withoutTokens(config)));
  usage.setContext(usage.contextFromConfig(config));
}

export const DEFAULT_CONFIG: AuthConfig = {
  isLoggedIn: false,
  role: "LICENSEE",
  isGuest: false,
  biometricsEnabled: false,
  animationsEnabled: true,
  hasWdsfLicense: false,
  registrationPolicy: "MEMBER_VALIDATION",
  appTheme: "system",
};

export const AuthService = {
  getAuthConfig: async (): Promise<AuthConfig> => {
    try {
      const [json, tokens] = await Promise.all([
        AsyncStorage.getItem(AUTH_KEY),
        getTokens().catch((error: unknown): Tokens => {
          // Token store unreadable (locked iPhone, #582) is NOT "logged out":
          // keep the stored preferences (isLoggedIn, role…) and just omit the
          // tokens. Falling back to DEFAULT_CONFIG here would let the next
          // saveAuthConfig persist a logged-out state.
          if (isTokenStoreUnavailable(error)) {
            logger.info("Token store unavailable — config without tokens");
            return {};
          }
          throw error;
        }),
      ]);
      const prefs = json
        ? (JSON.parse(json) as Partial<AuthConfig>)
        : undefined;
      const config: AuthConfig = {
        ...DEFAULT_CONFIG,
        ...prefs,
        // Tokens live in SecureStore, not the AsyncStorage prefs blob.
        authToken: tokens.authToken,
        refreshToken: tokens.refreshToken,
      };
      usage.setContext(usage.contextFromConfig(config));
      return config;
    } catch (error) {
      logger.error("Failed to load auth config", error);
    }
    return DEFAULT_CONFIG;
  },

  /**
   * Writes the PREFERENCES only (#592). The tokens in `config` are ignored:
   * they are written by login/register, the silent refresh (sessionRefresh)
   * and the impersonation switches, each through an explicit setTokens. A
   * get → modify → save racing a refresh would otherwise write back the
   * refresh token the rotation has just revoked — and log the user out.
   */
  saveAuthConfig: async (config: AuthConfig): Promise<void> => {
    try {
      await writeAuthConfig(config);
    } catch (error) {
      logger.error("Failed to save auth config", error);
    }
  },

  /**
   * Opens the session the server has just issued: a login, or a new Android
   * phone recognised by its restore key (#1557).
   */
  openSession: async (response: LoginResponse): Promise<void> => {
    const { access_token, refresh_token, user } = response;

    const currentConfig = await AuthService.getAuthConfig();
    const roles = rolesFrom(user);

    // Another account than the previous one (#940): none of its local
    // profile nor device-side data crosses over. Before the new tokens.
    const base = await sessionBaseFor(currentConfig, user.id);
    // Tokens first, explicitly (saveAuthConfig writes preferences only):
    // isLoggedIn must never be persisted without the session behind it.
    // Defence in depth (#892): the new account starts from an empty server
    // cache (memory + persisted copy) and per-account state, whatever a
    // previous session left behind. Only once the credentials are accepted
    // — a failed attempt changes nothing — and before the new tokens, so
    // nothing refetched in between can be this account's. Inside the
    // identity change (#902): a request of the previous session settling
    // after the purge no longer passes for current. Never throws.
    await setTokens(
      { authToken: access_token, refreshToken: refresh_token },
      runSessionEndCleanups,
    );
    // The refresh token a biometric lock kept for this same account is now
    // unreachable (#942); another account's went in sessionBaseFor.
    if (isSameAccount(currentConfig, user.id)) {
      revokeReplacedRefreshToken(currentConfig, refresh_token);
    }
    // A fresh session is never an impersonation (#598 review).
    await revokeImpersonationBackup();
    await dropImpersonationBackup();
    const newConfig: AuthConfig = {
      ...base,
      isLoggedIn: true,
      impersonating: undefined,
      impersonatedName: undefined,
      role: resolveSpace({
        ...previousSession(currentConfig),
        user: user.email,
        mainRole: user.role,
        roles,
      }),
      roles,
      mainRole: user.role,
      clubName: user.clubName, // Save clubName
      category: user.category ?? undefined,
      ageGroup: user.ageGroup ?? undefined,
      passportLevelLatin: user.passportLevelLatin ?? undefined,
      passportLevelStandard: user.passportLevelStandard ?? undefined,
      isGuest: false,
      // The store-review flag belongs to the previous account.
      isStoreReview:
        currentConfig.username === user.email
          ? currentConfig.isStoreReview
          : false,
      username: user.email,
      userId: user.id,
      lastLoginDate: new Date().toISOString(),
    };
    await AuthService.saveAuthConfig(newConfig);
    logger.info(`User logged in (Role: ${user.role})`);
    // Fire-and-forget: a push registration must never delay or fail a
    // login. The module swallows its own errors and is a no-op on builds
    // without Firebase (plugins are gated per variant in app.config.js).
    void registerDeviceTokenForPush();
  },

  /**
   * Log in the user via Backend API.
   */
  login: async (username: string, password?: string): Promise<void> => {
    try {
      const response = await api.post<LoginResponse>("/auth/login", {
        username,
        password,
      });

      await AuthService.openSession(response.data);
    } catch (error: unknown) {
      let message = "Unknown error";
      let status: number | undefined;

      if (axios.isAxiosError(error)) {
        status = error.response?.status;
        const data = error.response?.data as { message?: string } | undefined;
        message = data?.message ?? error.message;
      } else if (error instanceof Error) {
        message = error.message;
      }

      if (status === 401) {
        message = "Identifiant ou mot de passe incorrect";
      }

      // Never the identifier: it is an e-mail, personal data (#990).
      logger.info("Login attempt failed", { status });
      // Propagate to UI with friendly message. The status travels with it, so
      // the logger can tell a refusal (wrong password, 401: not a bug, never
      // sent to Sentry) from a real failure.
      if (status === undefined) throw new Error(message);
      throw new HttpError(status, "Login refused", null, message);
    }
  },

  /**
   * Register a new user with license verification.
   */
  register: async (
    email: string,
    password: string,
    licenseNumber: string,
    lastName: string,
    firstName: string,
    parentEmail?: string,
  ): Promise<void> => {
    try {
      const response = await api.post<LoginResponse>("/auth/register", {
        email,
        password,
        licenseNumber,
        lastName,
        firstName,
        // This app can send the attestation (#987): the server then creates
        // the account even when the licence is already held.
        canProveLicence: true,
        // Minor (#61): the parent receives the consent link. Sent only when
        // given — an older backend rejects unknown fields.
        ...(parentEmail ? { parentEmail } : {}),
      });

      const { access_token, refresh_token, user } = response.data;

      const currentConfig = await AuthService.getAuthConfig();
      const roles = rolesFrom(user);

      // A new account is never the previous one (#940).
      const base = await sessionBaseFor(currentConfig, user.id);
      // Same as login (#892, #902): a new account starts from an empty
      // cache, purged inside the identity change.
      await setTokens(
        { authToken: access_token, refreshToken: refresh_token },
        runSessionEndCleanups,
      );
      if (isSameAccount(currentConfig, user.id)) {
        revokeReplacedRefreshToken(currentConfig, refresh_token);
      }
      // A fresh session is never an impersonation (#598 review).
      await revokeImpersonationBackup();
      await dropImpersonationBackup();
      const newConfig: AuthConfig = {
        ...base,
        isLoggedIn: true,
        impersonating: undefined,
        impersonatedName: undefined,
        role: resolveSpace({
          ...previousSession(currentConfig),
          user: user.email,
          mainRole: user.role,
          roles,
        }),
        roles,
        mainRole: user.role,
        clubName: user.clubName,
        category: user.category ?? undefined,
        ageGroup: user.ageGroup ?? undefined,
        isGuest: false,
        // A brand-new account is never the store-review one (#929): the flag
        // left by a previous session must not turn off its usage measurement.
        isStoreReview: false,
        username: user.email,
        // Same as login: identifies the account (Sentry, CGU acceptance #894).
        userId: user.id,
        lastLoginDate: new Date().toISOString(),
      };
      await AuthService.saveAuthConfig(newConfig);
      // Même raison qu'au login : un nouvel inscrit est connecté dès ici, sans
      // repasser par login(), donc sans cet appel il n'enregistrerait son
      // appareil qu'à sa deuxième session.
      void registerDeviceTokenForPush();
      // Role only: the e-mail is personal data (#990).
      logger.info(`User registered (Role: ${user.role})`);
    } catch (error: unknown) {
      let message = "Erreur lors de l'inscription";

      if (axios.isAxiosError(error)) {
        const status = error.response?.status;
        const data = error.response?.data as
          | { message?: string; errors?: string[] }
          | undefined;

        if (status === 404) {
          message = "Numéro de licence introuvable. Vérifiez votre numéro FFD.";
        } else if (status === 409) {
          message = data?.message ?? "Email ou licence déjà utilisé";
        } else if (status === 400) {
          message =
            data?.errors?.join("\n") ?? data?.message ?? "Données invalides";
        } else {
          message = data?.message ?? error.message;
        }
      } else if (error instanceof Error) {
        message = error.message;
      }

      reportFormFailure("Registration failed", error);
      throw new ReportedError(message);
    }
  },

  /**
   * Log in as Guest.
   */
  loginAsGuest: async (): Promise<void> => {
    const currentConfig = await AuthService.getAuthConfig();
    const newConfig: AuthConfig = {
      ...currentConfig,
      isLoggedIn: true, // Guest is technically logged in for navigation purposes
      role: "GUEST",
      isGuest: true,
      username: undefined,
      lastLoginDate: new Date().toISOString(),
    };
    await AuthService.saveAuthConfig(newConfig);
    logger.info("User logged in as Guest");
  },

  /**
   * Impersonation « se connecter en tant que » (#545, admin). Sauvegarde la
   * session admin, échange le token contre celui de la cible (court, sans
   * refresh) et bascule la config. L'appelant refreshAuth() ensuite.
   *
   * The admin's tokens are set aside in SecureStore, never in the AsyncStorage
   * backup, which holds the preferences only (#591).
   */
  impersonate: async (
    targetUserId: string,
    targetName: string,
    reason?: string,
  ): Promise<void> => {
    const currentConfig = await AuthService.getAuthConfig();

    const response = await api.post<{
      access_token: string;
      user: {
        role: UserRole;
        roles?: UserRole[];
        email: string;
        clubName?: string | null;
        firstName?: string;
        lastName?: string;
      };
    }>("/auth/impersonate", { targetUserId, reason });
    const { access_token, user } = response.data;

    // A refresh in flight would rotate the admin's refresh token after the
    // backup: let it settle so the backup holds the current one.
    await waitForPendingRefresh();
    const impConfig: AuthConfig = {
      // Identity change (#879): none of the admin's own profile (licence
      // photo, WDSF flag, age group, Sentry id, club logo…) may show up in
      // the target's session; only device preferences (theme…) carry. The
      // admin's full config comes back from the backup at the stop.
      ...devicePreferencesOf(currentConfig),
      isLoggedIn: true,
      // An impersonation always opens on the target's main role.
      role: user.role,
      roles: rolesFrom(user),
      mainRole: user.role,
      clubName: user.clubName ?? undefined,
      username: user.email,
      isGuest: false,
      impersonating: true,
      impersonatedName: targetName,
    };
    // Preferences BEFORE the target's token (#598 review): at no point may
    // the app hold the target's JWT while believing it is the admin.
    await AsyncStorage.setItem(
      IMPERSONATION_BACKUP_KEY,
      JSON.stringify(withoutTokens(currentConfig)),
    );
    await writeAuthConfig(impConfig);
    try {
      // One atomic step under the token-store lock: back the admin's tokens
      // up in SecureStore (#591), wipe the session (and the offline queue),
      // write the target's short token. Aborts, changing nothing, when the
      // admin's session is unreadable or incomplete.
      await switchToImpersonation(access_token);
    } catch (error) {
      await AsyncStorage.removeItem(IMPERSONATION_BACKUP_KEY).catch(
        () => undefined,
      );
      await AuthService.saveAuthConfig(currentConfig);
      throw error;
    }
    // The offline license snapshot belongs to the admin's session: it must
    // neither be shown in the target's session nor survive the switch.
    await clearLicenseSnapshot();
    // Identity change (#879): the admin's server cache (memory + persisted
    // copy) and per-account state go, like at a logout. After the token
    // switch, so a refetch can only bring the target's data back.
    await runSessionEndCleanups();
    // Not the target's name: personal data (#990).
    logger.info("Impersonation started");
  },

  /**
   * Arrête l'impersonation et restaure la session admin d'origine. Without a
   * usable backup (both admin tokens and the preferences) the admin is sent
   * back to the login screen instead of staying "impersonating" with no
   * session.
   */
  stopImpersonation: async (): Promise<void> => {
    try {
      await api.post("/auth/impersonate/stop", {});
    } catch {
      // best-effort : on restaure la session quoi qu'il arrive
    }
    // A pre-#591 backup not migrated yet (launch migration failed): same move.
    await AuthService.migrateImpersonationBackup();
    const json = await AsyncStorage.getItem(IMPERSONATION_BACKUP_KEY);
    let prefs: AuthConfig | undefined;
    try {
      prefs = json ? (JSON.parse(json) as AuthConfig) : undefined;
    } catch {
      prefs = undefined; // backup illisible — l'admin devra se reconnecter
    }

    // Atomic under the token-store lock. Throws when the backup is
    // unreadable — before anything is switched: the admin stays in the
    // impersonation and can retry.
    let restored = false;
    if (prefs) {
      restored = await restoreFromImpersonation();
    } else {
      await clearTokens();
    }
    // Identity change (#879): the target's server cache (memory + persisted
    // copy) and per-account state go now that its token is gone, whatever
    // follows (a failed preferences write below ends the session too).
    // Never throws.
    await runSessionEndCleanups();
    const next: AuthConfig =
      prefs && restored
        ? prefs
        : {
            // Without the admin's preferences, the session ends on the
            // target's config: none of its own data stays (#599, #879).
            ...(prefs ?? withoutAccountData(await AuthService.getAuthConfig())),
            isLoggedIn: false,
            impersonating: undefined,
            impersonatedName: undefined,
          };
    try {
      await writeAuthConfig(next);
    } catch (error) {
      // Never leave the admin's JWT behind preferences that still say
      // "impersonating": end the session; the backup is kept for a retry.
      await clearTokens();
      throw error;
    }
    // Session switch: no offline license snapshot crosses it (it is rebuilt at
    // the admin's next online load).
    await clearLicenseSnapshot();
    // Only once the preferences are written (#598 review). Best-effort: the
    // switch back is done, a cleanup failure must not report it as failed.
    await dropImpersonationBackup();
    logger.info("Impersonation stopped");
  },

  /**
   * One-time launch migration of a plaintext impersonation backup (#591).
   * Idempotent and never throws: a failure is retried at the next launch, and
   * stopImpersonation runs it again before reading the backup.
   */
  migrateImpersonationBackup: async (): Promise<void> => {
    try {
      await migrateImpersonationBackup();
    } catch (error) {
      logger.error("Failed to migrate the impersonation backup", error);
    }
  },

  /**
   * Log out the user.
   */
  logout: async (): Promise<void> => {
    try {
      const currentConfig = await AuthService.getAuthConfig();
      const impersonating = currentConfig.impersonating === true;
      if (impersonating) {
        // Close the server-side impersonation log while the impersonation
        // token is still valid (#599). Best-effort: never blocks the logout.
        await api.post("/auth/impersonate/stop", {}).catch(() => undefined);
      }
      // During an impersonation the preferences are the impersonated
      // account's: fall back to the admin's own (the backup), and never keep
      // the third party's data on this device (#599).
      const baseConfig = impersonating
        ? ((await readImpersonationBackupPrefs()) ??
          withoutAccountData(currentConfig))
        : currentConfig;
      // Biometric quick-login re-uses the retained token (handleBiometricLogin →
      // getProfile). So when Face ID / Touch ID is enabled, logout LOCKS the app
      // (isLoggedIn=false) but keeps the tokens in the Keychain so the user can
      // unlock with biometrics. Without biometrics, logout fully wipes the tokens.
      // An impersonation is never kept for a biometric unlock: its backup is
      // dropped below, so it could never switch back to the admin.
      const keepTokensForBiometrics =
        currentConfig.biometricsEnabled === true &&
        currentConfig.impersonating !== true;
      // Space memory: the next login of this account (password or
      // biometrics) reopens this space. Shared with the session ends that
      // do not go through here (refused refresh…, #935).
      const newConfig: AuthConfig = loggedOutConfigOf(baseConfig);
      if (!keepTokensForBiometrics) {
        // Before clearTokens(): the unregister call is authenticated, so it
        // has to go out while the JWT is still valid. Only on a full logout —
        // the biometric path merely LOCKS the app for the same user, and
        // dropping the token there would kill push for Face ID users, who are
        // precisely the ones reopening the app most often.
        await unregisterDeviceTokenForPush();
        // Revoke the session's refresh token on the server (#942), or a copy
        // of it would stay usable for 30 days. Fire-and-forget: never waits
        // for the (maybe sleeping) backend nor fails the logout. During a
        // support access the live token is the target's short one (no
        // refresh token): the admin's own session is the one to close.
        // Read now, not from currentConfig: the unregister above may have
        // hit an expired access token and rotated the refresh token.
        revokeRefreshTokenInBackground(
          impersonating
            ? await readImpersonationBackupRefreshToken()
            : await liveRefreshToken(currentConfig.refreshToken),
        );
        // Explicit clear — setTokens never deletes on undefined.
        await clearTokens();
        // PII locale : le snapshot E-Licence hors-ligne (#416) part avec la
        // session. Conservé en mode biométrie (même utilisateur au déverrouillage).
        await clearLicenseSnapshot();
        // La file hors-ligne (#416) part avec les tokens : `clearTokens` la
        // purge, pour couvrir aussi les fins de session qui ne passent pas
        // par ici (refresh token expiré, bascules d'impersonation). Rien à
        // faire de plus ici — et le chemin biométrique, qui n'appelle pas
        // `clearTokens`, conserve donc la file : même utilisateur au
        // déverrouillage.
      } else if (supportsRestoreKey()) {
        // The session survives the lock, its restore key must not: signed
        // out, a new phone opens on the login screen (#1557). The device's
        // half goes with the cleanups below.
        forgetRestoreKeyInBackground(
          await liveRefreshToken(currentConfig.refreshToken),
        );
      }
      // The admin's tokens set aside by an impersonation never outlive the
      // session (#591). Never blocks the logout itself.
      await dropImpersonationBackup();
      await AuthService.saveAuthConfig(newConfig);
      // Cache serveur (mémoire + AsyncStorage) : vidé à chaque déconnexion,
      // biométrie comprise — il se recharge au déverrouillage.
      await runSessionEndCleanups();
      logger.info(
        `User logged out (tokens ${keepTokensForBiometrics ? "kept for biometrics" : "cleared"})`,
      );
    } catch (error) {
      logger.error("Failed to logout", error);
    }
  },

  /**
   * Ends the session of an account the server has just DELETED (#933). Not a
   * logout: logout() is made for an account that still exists and keeps its
   * e-mail (lastUser), its profile and — with biometrics — its tokens and
   * offline licence snapshot. Here nothing of that account stays on the
   * device: only the device preferences (devicePreferencesOf) survive.
   * Call it only once the deletion is confirmed by the server. Never throws:
   * each step is best-effort so one failure never skips the others.
   */
  endDeletedAccountSession: async (): Promise<void> => {
    // A refresh in flight could end the session on its own once the server
    // rejects the deleted account (endSessionState rewrites auth_config from
    // what it read): let it settle first, then pull the tokens at once so a
    // later request or refresh can neither use them nor revive the profile
    // (its compare-and-set finds the refresh token gone).
    await waitForPendingRefresh();
    try {
      // Explicit, biometrics or not: there is no account left to unlock.
      await clearTokens();
    } catch (error) {
      logger.error("Failed to clear the deleted account's tokens", error);
    }
    await wipeDeletedAccountData();
  },

  /** Switch the active space (display only; the server checks every role). */
  setActiveSpace: async (space: UserRole): Promise<void> => {
    const config = await AuthService.getAuthConfig();
    if (!(config.roles ?? [config.role]).includes(space)) return;
    await AuthService.saveAuthConfig({ ...config, role: space });
  },

  /**
   * Picks up a role change made in the back-office without a re-login, from a
   * `/users/me` profile the caller already fetched (no request of its own).
   * Keeps the active space if still held, else opens the main role. The
   * caller then refreshAuth(). No-op when logged out, as a guest, or when
   * nothing changed.
   */
  syncRolesFromProfile: async (
    profile: Pick<UserProfile, "email" | "role" | "roles" | "isStoreReview">,
  ): Promise<AuthConfig> => {
    const config = await AuthService.getAuthConfig();
    const isStoreReview = profile.isStoreReview === true;
    if (!config.isLoggedIn || config.isGuest) return config;
    const roles = rolesFrom(profile);
    const role = resolveSpace({
      previousSpace: config.role,
      previousUser: config.username,
      user: profile.email,
      mainRole: profile.role,
      roles,
    });
    if (
      sameRoles(config.roles, roles) &&
      config.mainRole === profile.role &&
      config.role === role &&
      (config.isStoreReview === true) === isStoreReview
    ) {
      return config;
    }
    const next: AuthConfig = {
      ...config,
      roles,
      mainRole: profile.role,
      role,
      isStoreReview,
    };
    await AuthService.saveAuthConfig(next);
    return next;
  },

  /**
   * Enable or disable biometrics.
   */
  setBiometricsEnabled: async (enabled: boolean): Promise<void> => {
    const currentConfig = await AuthService.getAuthConfig();
    const newConfig: AuthConfig = {
      ...currentConfig,
      biometricsEnabled: enabled,
    };
    await AuthService.saveAuthConfig(newConfig);
  },

  /**
   * Set the license photo URI.
   */
  setLicensePhoto: async (uri: string | null): Promise<void> => {
    const currentConfig = await AuthService.getAuthConfig();
    const newConfig: AuthConfig = {
      ...currentConfig,
      licensePhotoUri: uri ?? undefined, // undefined to remove key if null
    };
    await AuthService.saveAuthConfig(newConfig);
  },

  /**
   * Set the default library filter.
   */
  setDefaultLibraryFilter: async (
    filter: "default" | "style" | "likes",
  ): Promise<void> => {
    const currentConfig = await AuthService.getAuthConfig();
    const newConfig: AuthConfig = {
      ...currentConfig,
      defaultLibraryFilter: filter,
    };
    await AuthService.saveAuthConfig(newConfig);
  },

  /**
   * Set the default competition scope.
   */
  setDefaultCompetitionScope: async (
    scope: "all" | "registrant",
  ): Promise<void> => {
    const currentConfig = await AuthService.getAuthConfig();
    const newConfig: AuthConfig = {
      ...currentConfig,
      defaultCompetitionScope: scope,
    };
    await AuthService.saveAuthConfig(newConfig);
  },

  /**
   * Set the default competition status.
   */
  setDefaultCompetitionStatus: async (
    status: "UPCOMING" | "LIVE" | "PAST",
  ): Promise<void> => {
    const currentConfig = await AuthService.getAuthConfig();
    const newConfig: AuthConfig = {
      ...currentConfig,
      defaultCompetitionStatus: status,
    };
    await AuthService.saveAuthConfig(newConfig);
  },

  setAppTheme: async (theme: "light" | "dark" | "system"): Promise<void> => {
    const currentConfig = await AuthService.getAuthConfig();
    const newConfig: AuthConfig = {
      ...currentConfig,
      appTheme: theme,
    };
    await AuthService.saveAuthConfig(newConfig);
  },

  /**
   * Set animations enabled preference.
   */
  setAnimationsEnabled: async (enabled: boolean): Promise<void> => {
    const currentConfig = await AuthService.getAuthConfig();
    const newConfig: AuthConfig = {
      ...currentConfig,
      animationsEnabled: enabled,
    };
    await AuthService.saveAuthConfig(newConfig);
  },

  /**
   * Set dancer profile information.
   */
  setDancerProfile: async (profile: {
    ageGroup?: string;
    level?: string;
    category?: string;
  }): Promise<void> => {
    const currentConfig = await AuthService.getAuthConfig();
    const newConfig: AuthConfig = {
      ...currentConfig,
      ...profile,
    };
    await AuthService.saveAuthConfig(newConfig);
  },

  setWdsfLicenseEnabled: async (enabled: boolean): Promise<void> => {
    const currentConfig = await AuthService.getAuthConfig();
    const newConfig: AuthConfig = {
      ...currentConfig,
      hasWdsfLicense: enabled,
    };
    await AuthService.saveAuthConfig(newConfig);
  },

  /**
   * Set Registration Policy for Club Organizer
   */
  setRegistrationPolicy: async (policy: RegistrationPolicy): Promise<void> => {
    const currentConfig = await AuthService.getAuthConfig();
    const newConfig: AuthConfig = {
      ...currentConfig,
      registrationPolicy: policy,
    };
    await AuthService.saveAuthConfig(newConfig);
  },

  /**
   * Set the club logo image (for organizers). Same pattern as license photo.
   */
  setClubLogo: async (uri: string | null): Promise<void> => {
    const currentConfig = await AuthService.getAuthConfig();
    const newConfig: AuthConfig = {
      ...currentConfig,
      clubLogoUri: uri ?? undefined,
    };
    await AuthService.saveAuthConfig(newConfig);
  },

  /**
   * Raw getter/setter for club dashboard config.
   * The client is responsible for serializing/deserializing the structure.
   */
  getClubDashboardConfig: async (): Promise<string | null> => {
    const currentConfig = await AuthService.getAuthConfig();
    return currentConfig.clubDashboardConfig ?? null;
  },

  setClubDashboardConfig: async (config: string): Promise<void> => {
    const currentConfig = await AuthService.getAuthConfig();
    const newConfig: AuthConfig = {
      ...currentConfig,
      clubDashboardConfig: config,
    };
    await AuthService.saveAuthConfig(newConfig);
  },

  getProfile: async (): Promise<UserProfile> => {
    try {
      const response = await api.get<UserProfile>("/users/me");
      return response.data;
    } catch (error) {
      logger.error("Failed to fetch profile", error);
      throw error;
    }
  },

  verifyWdsfLicense: async (min: string): Promise<WdsfVerifyResponse> => {
    try {
      const response = await api.get<WdsfVerifyResponse>(
        `/wdsf/athlete/${min}`,
      );
      return response.data;
    } catch (error: unknown) {
      logger.error("Failed to verify WDSF license", error);
      let message = "Numéro MIN invalide ou introuvable.";

      if (axios.isAxiosError(error)) {
        if (error.response?.status === 401) {
          message = "Connectez-vous pour ajouter une licence WDSF.";
        } else {
          const data = error.response?.data as ApiErrorData | undefined;
          message = data?.message ?? message;
        }
      } else if (error instanceof Error) {
        message = error.message;
      }

      throw new Error(message);
    }
  },

  /**
   * Enregistre la licence WDSF sur le profil backend (PATCH /users/me).
   * À appeler après une vérification WDSF réussie pour que la fiche membre l'affiche.
   */
  saveWdsfToBackend: async (
    wdsf: {
      min: string;
      nationality?: string | null;
      licenseType?: string | null;
      ageGroup?: string | null;
      expiresOn?: string | null;
    } | null,
  ): Promise<void> => {
    try {
      await api.patch("/users/me", { wdsf });
    } catch (error: unknown) {
      // Surface the server reason (e.g. WDSF_NAME_MISMATCH) instead of axios's
      // generic "Request failed with status code 400".
      if (axios.isAxiosError(error)) {
        const data = error.response?.data as ApiErrorData | undefined;
        if (data?.message) throw new Error(data.message);
      }
      throw error;
    }
  },

  /**
   * Demande une réinitialisation de mot de passe
   */
  forgotPassword: async (email: string): Promise<void> => {
    try {
      await api.post("/auth/forgot-password", { email });
      logger.info("Password reset requested");
    } catch (error: unknown) {
      logger.error("Failed to request password reset", error);
      let message = "Erreur lors de la demande de réinitialisation.";

      if (axios.isAxiosError(error)) {
        const data = error.response?.data as ApiErrorData | undefined;
        message = data?.message ?? message;
      } else if (error instanceof Error) {
        message = error.message;
      }

      throw new Error(message);
    }
  },

  /**
   * Réinitialise le mot de passe avec un token
   */
  resetPassword: async (token: string, newPassword: string): Promise<void> => {
    try {
      await api.post("/auth/reset-password", {
        token,
        newPassword,
      });
      logger.info("Password reset successfully");
    } catch (error: unknown) {
      reportFormFailure("Failed to reset password", error);
      let message = "Erreur lors de la réinitialisation du mot de passe.";

      if (axios.isAxiosError(error)) {
        const errorData = error.response?.data as ApiErrorData | undefined;
        if (errorData?.errors && Array.isArray(errorData.errors)) {
          // Afficher les erreurs de validation du mot de passe
          message = errorData.errors.join("\n");
        } else {
          message = errorData?.message ?? message;
        }
      } else if (error instanceof Error) {
        message = error.message;
      }

      throw new Error(message);
    }
  },

  /**
   * Change le mot de passe (utilisateur authentifié)
   */
  changePassword: async (
    currentPassword: string,
    newPassword: string,
  ): Promise<void> => {
    try {
      // Names the session to keep: the server ends all the others (#1573).
      const { refreshToken } = await getTokens();
      await api.post("/auth/change-password", {
        currentPassword,
        newPassword,
        refresh_token: refreshToken,
      });
      logger.info("Password changed successfully");
    } catch (error: unknown) {
      reportFormFailure("Failed to change password", error);
      let message = "Erreur lors du changement de mot de passe.";

      if (axios.isAxiosError(error)) {
        const status = error.response?.status;
        const errorData = error.response?.data as ApiErrorData | undefined;

        if (isWrongPasswordRefusal(status, errorData)) {
          // 403 + code, not 401: no session refresh for a typo (#937).
          message = "Mot de passe actuel incorrect.";
        } else if (errorData?.errors && Array.isArray(errorData.errors)) {
          // Afficher les erreurs de validation du mot de passe
          message = errorData.errors.join("\n");
        } else {
          message = errorData?.message ?? message;
        }
      } else if (error instanceof Error) {
        message = error.message;
      }

      throw new Error(message);
    }
  },
};

/** A refused form is not a bug: a breadcrumb, never a Sentry event. */
function reportFormFailure(message: string, error: unknown): void {
  if (isFormRefusal(error)) logger.warn(message, error);
  else logger.error(message, error);
}

/**
 * Wipes the local data of an account the server has DELETED (#933, #935,
 * #936), once its tokens are gone. Shared by endDeletedAccountSession (the
 * deleting device) and a refresh refused with ACCOUNT_DELETED (its other
 * devices, or a deletion whose response was lost). Must not wait for a
 * refresh: it runs inside one in the second case. Never throws: each step is
 * best-effort so one failure never skips the others. No compare-and-set on
 * auth_config: the UI stays on the deleted session until the wipe ends, so
 * no login can interleave; a favourites sync already downloading may still
 * leave a file behind.
 */
async function wipeDeletedAccountData(accessToken?: string): Promise<void> {
  const config = await AuthService.getAuthConfig();
  // A biometric lock (logout) already dropped userId: the last access token
  // still names the account.
  const accountId = config.userId ?? subjectOf(accessToken);
  // Local only: the server dropped the device rows with the account, and
  // without tokens an unregister request could only fail. Never throws.
  await deleteLocalPushToken();
  await dropImpersonationBackup();
  // Its CGU acceptance copy (#930): the opaque account id no longer lingers
  // in that key. Never throws.
  if (accountId) await forgetCguAcceptance(accountId);
  await wipeAccountDeviceData(config);
  const deviceOnly: AuthConfig = {
    ...devicePreferencesOf(config),
    isLoggedIn: false,
    role: "LICENSEE",
    // The biometric quick-login unlocked this account's retained tokens:
    // gone with it. The next account turns it back on in the settings.
    biometricsEnabled: false,
  };
  try {
    await writeAuthConfig(deviceOnly);
  } catch (error) {
    logger.error("Failed to rewrite the preferences — removing them", error);
    // Never leave the deleted account's profile behind: lose the device
    // preferences rather than keep its data.
    await AsyncStorage.removeItem(AUTH_KEY).catch(() => undefined);
  }
  // Server cache, per-account stores, Sentry user, export file… Never throws.
  await runSessionEndCleanups();
  logger.info("Deleted account's local data wiped");
}

/**
 * Device-side leftovers a logout keeps for the same user (#936), wiped when
 * the account is deleted or another one logs in (#940): offline licence
 * snapshot + entry QR batch, planned deadline reminders and their keys,
 * downloaded favourites, the licence photo / club logo files and saved
 * programmes. Never throws.
 */
async function wipeAccountDeviceData(config: AuthConfig): Promise<void> {
  await bestEffort("licence snapshot", clearLicenseSnapshot);
  await bestEffort("deadline reminders", clearAllDeadlineReminders);
  await bestEffort("offline favourites", deleteFavoriteDownloads);
  await bestEffort("account images", () =>
    deleteAccountImages([config.licensePhotoUri, config.clubLogoUri]),
  );
  await bestEffort("competition presets", clearCompetitionPresets);
}

/**
 * Id of the account the local profile in `config` belongs to: the logged-in
 * one, the one the last logout remembered, else the one a biometric lock's
 * retained token names. Undefined when unknown.
 */
function previousAccountIdOf(config: AuthConfig): string | undefined {
  return config.userId ?? config.lastUserId ?? subjectOf(config.authToken);
}

/**
 * What a login / register of `userId` starts from (#940, #913). The same
 * account logging in again keeps its local profile (licence photo, level,
 * club settings…). Any other account — or when the previous one is unknown —
 * starts from the device preferences only, without the biometric quick-login
 * it never turned on, and the previous account's retained tokens, offline
 * queue, push token and device-side data go. Throws only when the token store refuses
 * the purge: the login then fails rather than hand the queue to this account.
 */
async function sessionBaseFor(
  config: AuthConfig,
  userId: string,
): Promise<Partial<AuthConfig>> {
  if (isSameAccount(config, userId)) return config;
  // A biometric lock kept the previous account's push registration: a new
  // FCM token leaves its server row dead even if this account's registration
  // fails (no retry), so its notifications never show here. Never throws.
  await deleteLocalPushToken();
  try {
    await clearTokens();
  } catch (error) {
    logger.error("Failed to purge the previous account's tokens", error);
    throw new Error(
      "Impossible de préparer la session sur cet appareil. Déverrouillez-le puis réessayez.",
    );
  }
  // Gone from the device: revoke the token a biometric lock kept on the
  // server too (#942), whatever happens to this login next. Never throws.
  revokeRefreshTokenInBackground(config.refreshToken);
  await wipeAccountDeviceData(config);
  logger.info("Another account logged in — previous local data wiped");
  return {
    ...DEFAULT_CONFIG,
    ...devicePreferencesOf(config),
    biometricsEnabled: false,
  };
}

/** Whether `userId` is the account the local profile in `config` belongs to. */
function isSameAccount(config: AuthConfig, userId: string): boolean {
  const previousId = previousAccountIdOf(config);
  return previousId !== undefined && previousId === userId;
}

/**
 * A login / register of the SAME account just stored a new session (#942):
 * the refresh token a biometric lock kept can no longer be reached and is
 * revoked on the server. Only once the new tokens are stored: if that fails
 * the kept ones still unlock the account. Fire-and-forget, never throws.
 */
function revokeReplacedRefreshToken(
  previous: AuthConfig,
  issued: string,
): void {
  if (previous.refreshToken !== issued) {
    revokeRefreshTokenInBackground(previous.refreshToken);
  }
}

/** Runs one step of a wipe, logging instead of throwing. */
async function bestEffort(
  label: string,
  step: () => Promise<void> | void,
): Promise<void> {
  try {
    await step();
  } catch (error) {
    logger.error(`Failed to wipe the account's ${label}`, error);
  }
}

setDeletedAccountSessionHandler(wipeDeletedAccountData);
