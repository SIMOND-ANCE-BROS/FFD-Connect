import { Injectable, Logger, UnauthorizedException } from "@nestjs/common";
import { JwtService } from "@nestjs/jwt";
import { Prisma } from "@prisma/client";
import * as crypto from "crypto";
import { resolveDisciplineProfile } from "../common/competition-level";
import { PrismaService } from "../prisma/prisma.service";
import { hashToken } from "../utils/token-hash.util";
import {
  idOnlySelect,
  refreshTokenFamilySelect,
  refreshTokenRotationSelect,
  rotationStatusSelect,
  sessionUserSelect,
  passwordOnlySelect,
} from "../utils/prisma-selects";
import { ACCOUNT_DISABLED_MESSAGE, accountBlockReason } from "./account-status";
import { rolesOf } from "./roles";
import { LoginResponse } from "./auth.service";

const INVALID_REFRESH_TOKEN = "Invalid or expired refresh token";

/**
 * `code` of a refresh refused because the account no longer exists (#935):
 * the app then wipes that account's local data, as on the device the
 * deletion was made from. The message stays the generic one, so an app that
 * does not know the code ends the session as for any rejected refresh.
 */
export const ACCOUNT_DELETED_CODE = "ACCOUNT_DELETED";

function deletedAccountRefusal(): UnauthorizedException {
  return new UnauthorizedException({
    statusCode: 401,
    error: "Unauthorized",
    message: INVALID_REFRESH_TOKEN,
    code: ACCOUNT_DELETED_CODE,
  });
}

/**
 * How long after its rotation an already-rotated refresh token may come back
 * without being treated as stolen (#687). It absorbs a legitimate race: two
 * app instances or back-office tabs sending the same token a few seconds
 * apart, or a client retrying right after losing the rotation response. The
 * late request is still refused (401) — the window only spares the family.
 */
export const REFRESH_REUSE_GRACE_MS = 10_000;

/**
 * Serialises every change to a user's refresh tokens on the user row: a
 * rotation and a revocation can no longer interleave so that the revocation's
 * READ COMMITTED snapshot misses the token the rotation inserts (#687, raised
 * in the review of #686).
 */
async function lockUserSessions(
  tx: Prisma.TransactionClient,
  userId: string,
): Promise<void> {
  await tx.$queryRaw(
    Prisma.sql`SELECT id FROM "User" WHERE id = ${userId} FOR UPDATE`,
  );
}

/** Whether a token created at `at` predates a password reset's stamp (#886). */
function predatesStamp(
  tokensValidAfter: Date | null | undefined,
  at: Date | undefined,
): boolean {
  return Boolean(tokensValidAfter && at && at < tokensValidAfter);
}

type SessionUser = Prisma.UserGetPayload<{
  select: typeof refreshTokenRotationSelect.user.select;
}>;

/**
 * The live token of a family, if any: the definition of an open session. A
 * pre-#687 root has no familyId: its family is its own id.
 */
function liveTokenOf(userId: string, familyId: string) {
  return {
    userId,
    revoked: false,
    expiresAt: { gt: new Date() },
    OR: [{ familyId }, { id: familyId }],
  } satisfies Prisma.RefreshTokenWhereInput;
}

@Injectable()
export class AuthTokenService {
  private readonly logger = new Logger(AuthTokenService.name);
  private readonly REFRESH_TOKEN_EXPIRY_DAYS = 30;
  private readonly ACCESS_TOKEN_EXPIRY_MINUTES = 60;

  constructor(
    private prisma: PrismaService,
    private jwtService: JwtService,
  ) {}

  /**
   * @param verifiedPasswordHashes SHA-256 fingerprints of the password hash(es)
   *   the credentials were verified against (login only). Re-read under the
   *   user row lock: if a password reset replaced the hash since, the login is
   *   refused (401), so no token can slip in behind the reset's revocation
   *   (#886). It depends on no clock. Omitted (registration: a new account)
   *   = nothing to compare.
   */
  async createRefreshToken(userId: string, verifiedPasswordHashes?: string[]) {
    const plainToken = crypto.randomBytes(64).toString("hex");
    const tokenHash = hashToken(plainToken);
    const expiresAt = new Date();
    expiresAt.setDate(expiresAt.getDate() + this.REFRESH_TOKEN_EXPIRY_DAYS);

    await this.cleanupExpiredTokens(userId);

    // A login starts a new family (#687), rooted at the token itself.
    const id = crypto.randomUUID();
    const record = await this.prisma.$transaction(async (tx) => {
      // Same lock as rotation and revocation: either the reset has committed
      // (the new hash is read below) or it waits for this token and revokes it.
      await lockUserSessions(tx, userId);
      if (verifiedPasswordHashes) {
        const user = await tx.user.findUnique({
          where: { id: userId },
          select: passwordOnlySelect,
        });
        if (
          !user ||
          !verifiedPasswordHashes.includes(hashToken(user.password))
        ) {
          throw new UnauthorizedException("Invalid credentials");
        }
      }
      return tx.refreshToken.create({
        data: { id, token: tokenHash, userId, expiresAt, familyId: id },
      });
    });

    // Return plain token for the caller to send to client (DB only stores hash)
    return { ...record, token: plainToken };
  }

  /**
   * @param accessToken the app's last access token, expired or not (sent by
   *   apps from #935 on). Only read when the refresh token is unknown, to
   *   tell a deleted account (its refresh tokens went with it) from an
   *   ordinary expiry. It never authenticates anything.
   */
  async refreshAccessToken(
    refreshToken: string,
    accessToken?: string,
  ): Promise<LoginResponse> {
    const tokenHash = hashToken(refreshToken);
    const tokenRecord = await this.prisma.refreshToken.findUnique({
      where: { token: tokenHash },
      select: refreshTokenRotationSelect,
    });

    if (!tokenRecord) {
      if (await this.namesDeletedAccount(accessToken)) {
        throw deletedAccountRefusal();
      }
      throw new UnauthorizedException(INVALID_REFRESH_TOKEN);
    }
    // A token issued before #687 has no familyId: its family is its own id.
    const familyId = tokenRecord.familyId ?? tokenRecord.id;

    if (tokenRecord.revoked) {
      await this.handleRevokedTokenReuse(tokenRecord, familyId);
      throw new UnauthorizedException(INVALID_REFRESH_TOKEN);
    }
    if (tokenRecord.expiresAt < new Date()) {
      throw new UnauthorizedException(INVALID_REFRESH_TOKEN);
    }

    const user = tokenRecord.user;

    // A disabled account's session is over, whatever the token says. Fast
    // path only: the decisive check runs again under the user row lock.
    if (accountBlockReason(user)) {
      throw new UnauthorizedException(ACCOUNT_DISABLED_MESSAGE);
    }

    const newPlainToken = crypto.randomBytes(64).toString("hex");
    const newTokenHash = hashToken(newPlainToken);
    const expiresAt = new Date();
    expiresAt.setDate(expiresAt.getDate() + this.REFRESH_TOKEN_EXPIRY_DAYS);

    // Atomic consumption (#681). The read above is only a fast path: two
    // concurrent refreshes with the same token both pass it. The conditional
    // updateMany is the real gate — the second writer re-evaluates
    // `revoked: false` after the first commits and matches nothing. Exactly
    // one caller rotates; the loser gets the same 401 as a revoked token and
    // nothing else happens. It raced the winner by milliseconds: a legitimate
    // client racing itself across tabs/app instances (#676), never a replay,
    // so no family revocation either (#687).
    const now = new Date();
    const rotated = await this.prisma.$transaction(async (tx) => {
      // User row first, then token rows: the same lock order as every
      // revocation, so a concurrent "revoke all" cannot miss the new token.
      await lockUserSessions(tx, user.id);
      // Status read again under the lock (#884): a disable (account or club)
      // that committed while this refresh waited is seen here, so no token
      // is issued after it. A disable that commits later revokes the token
      // inserted here — it takes the same user row lock first.
      const status = await tx.user.findUnique({
        where: { id: user.id },
        select: rotationStatusSelect,
      });
      if (!status) {
        return "deleted";
      }
      if (accountBlockReason(status)) {
        return "blocked";
      }
      // A token created before a password reset never rotates (#886).
      if (predatesStamp(status.tokensValidAfter, tokenRecord.createdAt)) {
        return "lost";
      }
      const consumed = await tx.refreshToken.updateMany({
        where: { id: tokenRecord.id, revoked: false, expiresAt: { gt: now } },
        data: { revoked: true, revokedAt: now },
      });
      if (consumed.count !== 1) {
        return "lost";
      }
      // The new token stays in its parent's family (a pre-#687 parent's id
      // becomes the family id, joining the chain to its root).
      await tx.refreshToken.create({
        data: {
          token: newTokenHash,
          userId: user.id,
          expiresAt,
          familyId,
          lineageId: tokenRecord.lineageId,
        },
        select: idOnlySelect,
      });
      // A refresh is a returning session: keep lastLoginAt meaningful for
      // users who stay logged in and never go through login() again.
      await tx.user.update({
        where: { id: user.id },
        data: { lastLoginAt: now },
        select: idOnlySelect,
      });
      return "rotated";
    });

    if (rotated === "deleted") {
      throw deletedAccountRefusal();
    }
    if (rotated === "blocked") {
      throw new UnauthorizedException(ACCOUNT_DISABLED_MESSAGE);
    }
    if (rotated !== "rotated") {
      throw new UnauthorizedException(INVALID_REFRESH_TOKEN);
    }

    return this.sessionResponse(user, newPlainToken);
  }

  /** What a login answers, for an account read with `sessionUserSelect`. */
  private sessionResponse(
    user: SessionUser,
    refreshToken: string,
  ): LoginResponse {
    const disciplineProfile = resolveDisciplineProfile(user);
    const payload = {
      email: user.email,
      sub: user.id,
      role: user.role,
      clubName: user.clubName,
    };
    const access_token = this.jwtService.sign(payload, {
      expiresIn: `${this.ACCESS_TOKEN_EXPIRY_MINUTES}m`,
    });

    return {
      access_token,
      refresh_token: refreshToken,
      user: {
        id: user.id,
        email: user.email,
        firstName: user.firstName,
        lastName: user.lastName,
        role: user.role,
        roles: rolesOf(user),
        clubId: user.clubId,
        clubName: user.clubName,
        licenseNumber: user.license?.number,
        category: disciplineProfile.category ?? null,
        ageGroup: user.ageGroup ?? null,
        passportLevelLatin: disciplineProfile.passportLevelLatin ?? null,
        passportLevelStandard: disciplineProfile.passportLevelStandard ?? null,
      },
    };
  }

  /**
   * Whether a validly signed access token (expiry ignored: the app refreshes
   * once it has expired) names an account that no longer exists. Account ids
   * are never reused, so a signed token of a missing account means a deleted
   * one. Only the holder of that account's token learns it. Any doubt (no
   * token, bad signature, no subject, lookup failure) answers false: the
   * caller then sends the generic refusal.
   */
  private async namesDeletedAccount(
    accessToken: string | undefined,
  ): Promise<boolean> {
    if (!accessToken) return false;
    try {
      const { sub } = this.jwtService.verify<{ sub?: unknown }>(accessToken, {
        ignoreExpiration: true,
        // A legitimate app always holds a token younger than its refresh
        // token: an older one (a leaked backup) answers nothing more.
        maxAge: `${this.REFRESH_TOKEN_EXPIRY_DAYS + 1}d`,
      });
      if (typeof sub !== "string" || sub.length === 0) return false;
      const user = await this.prisma.user.findUnique({
        where: { id: sub },
        select: idOnlySelect,
      });
      return user === null;
    } catch {
      return false;
    }
  }

  /**
   * Logout (#947): revokes the whole family of the presented token, its live
   * descendant included, even when that token was already rotated away or
   * has expired. A logout that races a refresh still in flight on the device
   * would otherwise leave the freshly rotated token — which the device never
   * received — valid for its whole lifetime. Holding any token of the family
   * proves membership; a stolen stale token can at worst log the user out,
   * which reuse detection (#687) already allows. The user's other families
   * (other devices, other logins) are never touched.
   *
   * @returns false only for an unknown token (nothing revoked: the caller
   *   answers 401). A known token answers true even when its family was
   *   already fully revoked (an earlier logout, reuse detection, password
   *   reset): logout is idempotent for whoever holds a real token.
   */
  async revokeRefreshToken(refreshToken: string): Promise<boolean> {
    const token = await this.prisma.refreshToken.findUnique({
      where: { token: hashToken(refreshToken) },
      select: refreshTokenFamilySelect,
    });
    if (!token) {
      return false;
    }
    // A token issued before #687 has no familyId: its family is its own id.
    const familyId = token.familyId ?? token.id;
    const count = await this.revokeFamily(token.userId, familyId);
    // Diagnostic only (#980): the same token at /auth/refresh would raise the
    // reuse warning; at logout it is legitimate (a device logging out late),
    // so debug level. Ids only: never the token.
    if (
      token.revokedAt &&
      Date.now() - token.revokedAt.getTime() >= REFRESH_REUSE_GRACE_MS
    ) {
      this.logger.debug(
        `Logout with a refresh token revoked beyond the grace window (user ${token.userId}, family ${familyId}): ${count} live token(s) revoked`,
      );
    }
    return true;
  }

  /**
   * Runs `action` for the live session `refreshToken` belongs to, under the
   * user lock: a logout or a revocation either has committed (nothing runs)
   * or waits for the action (#1557).
   *
   * @returns false when the token is not the live one of a session of `userId`.
   */
  async withLiveSession(
    userId: string,
    refreshToken: string,
    action: (tx: Prisma.TransactionClient, familyId: string) => Promise<void>,
  ): Promise<boolean> {
    return this.prisma.$transaction(async (tx) => {
      await lockUserSessions(tx, userId);
      const token = await tx.refreshToken.findFirst({
        where: {
          token: hashToken(refreshToken),
          userId,
          revoked: false,
          expiresAt: { gt: new Date() },
        },
        select: refreshTokenFamilySelect,
      });
      if (!token) return false;
      await action(tx, token.familyId ?? token.id);
      return true;
    });
  }

  /** Deletes the restore key of the token's session, live or not (#1557). */
  async deleteRestoreKeyOf(refreshToken: string): Promise<void> {
    const token = await this.prisma.refreshToken.findUnique({
      where: { token: hashToken(refreshToken) },
      select: refreshTokenFamilySelect,
    });
    if (!token) return;
    await this.prisma.$transaction(async (tx) => {
      // Same lock as a registration: whichever committed first, the key of
      // one already stored goes.
      await lockUserSessions(tx, token.userId);
      await tx.restoreKey.deleteMany({
        where: { userId: token.userId, familyId: token.familyId ?? token.id },
      });
    });
  }

  /**
   * Opens a session of its own on the phone that proved it holds `key`
   * (#1557, ADR-0031). The key is worth what the session it was created from
   * is worth: once that one has ended, for any reason (logout, password
   * reset, disabled account, reuse detection, 30 days without a refresh), the
   * key opens nothing. No revocation has to know about restore keys.
   *
   * @param challengeIssuedAt issue date of the signed challenge. Recorded on
   *   the key: that challenge and the older ones are never accepted again.
   */
  async openRestoredSession(
    key: {
      id: string;
      credentialId: string;
      userId: string;
      familyId: string;
    },
    challengeIssuedAt: Date,
  ): Promise<LoginResponse | "over" | "replayed"> {
    await this.cleanupExpiredTokens(key.userId);
    const plainToken = crypto.randomBytes(64).toString("hex");
    const id = crypto.randomUUID();
    const expiresAt = new Date();
    expiresAt.setDate(expiresAt.getDate() + this.REFRESH_TOKEN_EXPIRY_DAYS);

    return this.prisma.$transaction(async (tx) => {
      await lockUserSessions(tx, key.userId);
      const user = await tx.user.findUnique({
        where: { id: key.userId },
        select: sessionUserSelect,
      });
      if (!user || accountBlockReason(user)) return "over";
      const live = await tx.refreshToken.findFirst({
        where: liveTokenOf(key.userId, key.familyId),
        select: { createdAt: true, lineageId: true },
      });
      if (!live || predatesStamp(user.tokensValidAfter, live.createdAt)) {
        return "over";
      }
      const used = await tx.restoreKey.updateMany({
        where: {
          id: key.id,
          // Not replaced since its signature was checked.
          credentialId: key.credentialId,
          OR: [{ lastUsedAt: null }, { lastUsedAt: { lt: challengeIssuedAt } }],
        },
        data: { lastUsedAt: challengeIssuedAt },
      });
      if (used.count !== 1) return "replayed";
      await tx.refreshToken.create({
        data: {
          id,
          token: hashToken(plainToken),
          userId: user.id,
          expiresAt,
          familyId: id,
          lineageId: live.lineageId ?? key.familyId,
        },
        select: idOnlySelect,
      });
      await tx.user.update({
        where: { id: user.id },
        data: { lastLoginAt: new Date() },
        select: idOnlySelect,
      });
      return this.sessionResponse(user, plainToken);
    });
  }

  /**
   * @param options.stampTokensValidAfter also stamps `User.tokensValidAfter`
   *   in the same locked transaction (password reset, #886), so the
   *   revocation and the "nothing issued before this" rule commit together.
   * @param options.beforeRevoke extra writes run in that same transaction,
   *   right after the lock: a password reset changes the password and spends
   *   its reset token there, so a failure leaves nothing half done.
   * @param options.exceptSessionOf a refresh token of the one session to keep
   *   (password change, #1573). Any token of its family will do: a refresh may
   *   have rotated it while the request was under way. Unknown, or another
   *   account's: nothing is kept.
   */
  async revokeAllUserTokens(
    userId: string,
    options: {
      stampTokensValidAfter?: boolean;
      beforeRevoke?: (tx: Prisma.TransactionClient) => Promise<void>;
      exceptSessionOf?: string;
    } = {},
  ): Promise<number> {
    // Under the user lock: a rotation in flight has either committed (its new
    // token is visible here and gets revoked) or runs afterwards and finds
    // its own token already revoked.
    const result = await this.prisma.$transaction(async (tx) => {
      await lockUserSessions(tx, userId);
      await options.beforeRevoke?.(tx);
      const now = new Date();
      if (options.stampTokensValidAfter) {
        await tx.user.update({
          where: { id: userId },
          data: { tokensValidAfter: now },
          select: idOnlySelect,
        });
      }
      const kept = options.exceptSessionOf
        ? await tx.refreshToken.findFirst({
            where: { token: hashToken(options.exceptSessionOf), userId },
            select: refreshTokenFamilySelect,
          })
        : null;
      const keptFamily = kept && (kept.familyId ?? kept.id);
      return tx.refreshToken.updateMany({
        where: {
          userId,
          revoked: false,
          // `familyId` is null before #687: a plain `not` would skip those.
          ...(keptFamily
            ? {
                id: { not: keptFamily },
                OR: [{ familyId: null }, { familyId: { not: keptFamily } }],
              }
            : {}),
        },
        data: {
          revoked: true,
          revokedAt: now,
        },
      });
    });

    return result.count;
  }

  /**
   * An already-revoked refresh token came back (#687). Within the grace
   * window it is a legitimate late racer: refused, nothing else. Beyond it,
   * whoever presents it replays a credential that was rotated away — the
   * thief, or the victim whose token the thief already rotated — so the whole
   * family, its live descendant included, is revoked. So is every session
   * restored from the same login (#1557), which a thief could have opened to
   * outlive this. The user's other logins are never touched.
   *
   * A token revoked by logout, password reset or an admin has no live
   * descendant: the family revocation then matches nothing.
   */
  private async handleRevokedTokenReuse(
    token: { userId: string; revokedAt: Date | null; lineageId: string | null },
    familyId: string,
  ): Promise<void> {
    if (
      token.revokedAt &&
      Date.now() - token.revokedAt.getTime() < REFRESH_REUSE_GRACE_MS
    ) {
      return;
    }

    const count = await this.revokeFamily(
      token.userId,
      familyId,
      token.lineageId ?? familyId,
    );

    // Ids only: never the token, never an e-mail address.
    this.logger.warn(
      `Refresh token reuse detected (user ${token.userId}, family ${familyId}): ${count} live token(s) revoked`,
    );
  }

  /**
   * Revokes every live token of one family of one user, under the user lock:
   * a rotation in flight has either committed (its new token is visible here
   * and gets revoked) or runs afterwards and finds its own token revoked.
   *
   * @param lineageId also revokes the sessions restored from that first family
   *   (#1557), the first one included.
   * @returns the number of tokens revoked (0 when the family was already dead).
   */
  private async revokeFamily(
    userId: string,
    familyId: string,
    lineageId?: string,
  ): Promise<number> {
    const revoked = await this.prisma.$transaction(async (tx) => {
      await lockUserSessions(tx, userId);
      return tx.refreshToken.updateMany({
        where: {
          userId,
          revoked: false,
          // `id` also catches a pre-#687 root, whose familyId is still null.
          OR: [
            { familyId },
            { id: familyId },
            ...(lineageId ? [{ lineageId }] : []),
            ...(lineageId && lineageId !== familyId
              ? [{ familyId: lineageId }, { id: lineageId }]
              : []),
          ],
        },
        data: { revoked: true, revokedAt: new Date() },
      });
    });
    return revoked.count;
  }

  private async cleanupExpiredTokens(userId: string): Promise<void> {
    await this.prisma.refreshToken.deleteMany({
      where: {
        userId,
        expiresAt: {
          lt: new Date(),
        },
      },
    });
  }
}
