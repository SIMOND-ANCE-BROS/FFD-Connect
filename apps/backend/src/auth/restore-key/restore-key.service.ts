import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
  UnauthorizedException,
} from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { Prisma } from "@prisma/client";
import {
  generateAuthenticationOptions,
  generateRegistrationOptions,
  verifyAuthenticationResponse,
  verifyRegistrationResponse,
  type AuthenticationResponseJSON,
  type RegistrationResponseJSON,
} from "@simplewebauthn/server";
import { PrismaService } from "../../prisma/prisma.service";
import {
  idOnlySelect,
  restoreKeyVerificationSelect,
} from "../../utils/prisma-selects";
import type { LoginResponse } from "../auth.service";
import { AuthTokenService } from "../auth-token.service";
import {
  issueRestoreChallenge,
  readRestoreChallenge,
} from "./restore-key-challenge";
import { loadRestoreKeyConfig } from "./restore-key.config";

/** The only algorithm Play services uses for a restore key (ECDSA P-256). */
const ES256 = -7;

const RP_NAME = "FFD Connect";

/**
 * Answers of a refused restoration. The app tells them apart by status: 400
 * = try again with a new challenge, 401 = this key is over, erase it.
 */
const INVALID_CHALLENGE = "Invalid or expired challenge";
const INVALID_KEY = "Invalid restore key";

/** A credential id: base64url, 1 to 1023 bytes (WebAuthn). */
const CREDENTIAL_ID = /^[\w-]{2,1364}$/;

/** The phone's answer as an object, or null. Its content stays untrusted. */
function parseResponse<T extends { id: string }>(json: string): T | null {
  try {
    const parsed: unknown = JSON.parse(json);
    return typeof parsed === "object" &&
      parsed !== null &&
      "id" in parsed &&
      typeof parsed.id === "string" &&
      CREDENTIAL_ID.test(parsed.id)
      ? (parsed as T)
      : null;
  } catch {
    return null;
  }
}

/**
 * Android "Restore Credentials" (#1557, ADR-0031): the person who moves to a
 * new phone finds the app signed in. The old phone registers a key pair held
 * by Google Play services; the new one proves it received it by signing a
 * challenge, and gets a session of its own.
 *
 * A key lives exactly as long as the session it was created from: see
 * `AuthTokenService.openRestoredSession`.
 */
@Injectable()
export class RestoreKeyService {
  private readonly logger = new Logger(RestoreKeyService.name);
  private readonly config: { rpId: string; origins: string[] } | null;
  private readonly secret: string;

  constructor(
    configService: ConfigService,
    private readonly prisma: PrismaService,
    private readonly authTokenService: AuthTokenService,
  ) {
    this.secret = configService.getOrThrow<string>("JWT_SECRET");
    const config = loadRestoreKeyConfig((key) =>
      configService.get<string>(key),
    );
    this.config = config.enabled ? config : null;
    if (!config.enabled) {
      const message = `Android restore keys disabled: ${config.reason}`;
      if (config.notConfigured) this.logger.log(message);
      else this.logger.warn(message);
    }
  }

  private requireConfig() {
    if (!this.config) throw new NotFoundException();
    return this.config;
  }

  /** What the signed-in phone needs to create its key. */
  async registrationOptions(userId: string): Promise<string> {
    const { rpId } = this.requireConfig();
    const options = await generateRegistrationOptions({
      rpName: RP_NAME,
      rpID: rpId,
      // Opaque id and the app's name: no e-mail nor person's name is handed
      // to Google Play services.
      userID: new TextEncoder().encode(userId),
      userName: RP_NAME,
      userDisplayName: RP_NAME,
      challenge: issueRestoreChallenge(this.secret, `register:${userId}`),
      attestationType: "none",
      authenticatorSelection: {
        residentKey: "required",
        requireResidentKey: true,
        // Silent by design: nobody is asked for a fingerprint.
        userVerification: "discouraged",
      },
      supportedAlgorithmIDs: [ES256],
    });
    return JSON.stringify(options);
  }

  /** Stores the key of the session `refreshToken` belongs to, one per session. */
  async register(
    userId: string,
    refreshToken: string,
    responseJson: string,
  ): Promise<void> {
    const { rpId, origins } = this.requireConfig();
    const response = parseResponse<RegistrationResponseJSON>(responseJson);
    if (!response) throw new BadRequestException(INVALID_KEY);

    const verification = await verifyRegistrationResponse({
      response,
      expectedChallenge: (challenge) =>
        readRestoreChallenge(this.secret, `register:${userId}`, challenge) !==
        null,
      expectedOrigin: origins,
      expectedRPID: rpId,
      requireUserVerification: false,
      supportedAlgorithmIDs: [ES256],
    }).catch((error: unknown) => {
      this.logRefusal("registration", error);
      return null;
    });
    if (!verification?.verified) throw new BadRequestException(INVALID_KEY);

    const { id: credentialId, publicKey } =
      verification.registrationInfo.credential;
    const stored = await this.authTokenService
      .withLiveSession(userId, refreshToken, async (tx, familyId) => {
        const key = {
          credentialId,
          publicKey: new Uint8Array(publicKey),
          lastUsedAt: null,
        };
        await tx.restoreKey.upsert({
          where: { familyId },
          create: { ...key, userId, familyId },
          update: key,
          select: idOnlySelect,
        });
      })
      .catch((error: unknown) => {
        // The identifier already belongs to another session's key.
        if (
          error instanceof Prisma.PrismaClientKnownRequestError &&
          error.code === "P2002"
        ) {
          throw new ConflictException(INVALID_KEY);
        }
        throw error;
      });
    // Not a 401: the access token is fine, only the refresh token rotated or
    // ended meanwhile. The app tries again at its next launch.
    if (!stored) throw new ConflictException("Session no longer current");
  }

  /**
   * Forgets the key of a session that stays alive on the server: a logout
   * with biometric unlock only locks the app. Holding the refresh token is
   * the proof, as for a logout. Silent about an unknown token.
   */
  async forget(refreshToken: string): Promise<void> {
    await this.authTokenService.deleteRestoreKeyOf(refreshToken);
  }

  /** Anonymous: the new phone does not know yet whose key it holds. */
  async sessionOptions(): Promise<string> {
    const { rpId } = this.requireConfig();
    const options = await generateAuthenticationOptions({
      rpID: rpId,
      challenge: issueRestoreChallenge(this.secret, "session"),
      allowCredentials: [],
      userVerification: "discouraged",
    });
    return JSON.stringify(options);
  }

  /** Opens a session on the phone that proves it holds the key. */
  async openSession(responseJson: string): Promise<LoginResponse> {
    const { rpId, origins } = this.requireConfig();
    const response = parseResponse<AuthenticationResponseJSON>(responseJson);
    if (!response) throw new BadRequestException(INVALID_CHALLENGE);

    const key = await this.prisma.restoreKey.findUnique({
      where: { credentialId: response.id },
      select: restoreKeyVerificationSelect,
    });
    if (!key) throw new UnauthorizedException(INVALID_KEY);

    let challengeIssuedAt: Date | null = null;
    const verification = await verifyAuthenticationResponse({
      response,
      expectedChallenge: (challenge) => {
        challengeIssuedAt = readRestoreChallenge(
          this.secret,
          "session",
          challenge,
        );
        return challengeIssuedAt !== null;
      },
      expectedOrigin: origins,
      expectedRPID: rpId,
      requireUserVerification: false,
      // Play services always answers 0: no clone detection to expect from it.
      credential: {
        id: key.credentialId,
        publicKey: new Uint8Array(key.publicKey),
        counter: 0,
      },
    }).catch((error: unknown) => {
      this.logRefusal("session", error);
      return null;
    });
    if (!challengeIssuedAt) throw new BadRequestException(INVALID_CHALLENGE);
    if (!verification?.verified) throw new UnauthorizedException(INVALID_KEY);

    const session = await this.authTokenService.openRestoredSession(
      key,
      challengeIssuedAt,
    );
    if (session === "replayed")
      throw new BadRequestException(INVALID_CHALLENGE);
    if (session === "over") throw new UnauthorizedException(INVALID_KEY);
    this.logger.log(`Session restored on a new device (user ${key.userId})`);
    return session;
  }

  /** The library's reason (wrong origin, bad signature…): never the payload. */
  private logRefusal(step: string, error: unknown): void {
    this.logger.warn(
      `Restore key ${step} refused: ${error instanceof Error ? error.name : "unknown error"}`,
    );
  }
}
