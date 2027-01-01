import {
  BadRequestException,
  ConflictException,
  Logger,
  NotFoundException,
  UnauthorizedException,
} from "@nestjs/common";
import type { ConfigService } from "@nestjs/config";
import { Prisma } from "@prisma/client";
import type { PrismaService } from "../../prisma/prisma.service";
import type { AuthTokenService } from "../auth-token.service";
import { FakeAndroidPhone } from "./fake-android-phone.mock";
import { RestoreKeyService } from "./restore-key.service";

describe("RestoreKeyService (#1557)", () => {
  const SESSION = { access_token: "a", refresh_token: "r", user: { id: "u1" } };
  const upsert = jest.fn();
  const findUnique = jest.fn();
  const tokens = {
    withLiveSession: jest.fn(),
    openRestoredSession: jest.fn(),
    deleteRestoreKeyOf: jest.fn(),
  };
  let service: RestoreKeyService;
  let phone: FakeAndroidPhone;

  const build = (env: Record<string, string>) =>
    new RestoreKeyService(
      {
        get: (key: string) => env[key],
        getOrThrow: () => "test-secret-key-for-ci-min-32-chars!!",
      } as unknown as ConfigService,
      { restoreKey: { findUnique } } as unknown as PrismaService,
      tokens as unknown as AuthTokenService,
    );

  beforeEach(() => {
    jest.resetAllMocks();
    jest.spyOn(Logger.prototype, "log").mockImplementation();
    jest.spyOn(Logger.prototype, "warn").mockImplementation();
    tokens.withLiveSession.mockImplementation(
      async (
        _user: string,
        _token: string,
        action: (tx: unknown, familyId: string) => Promise<void>,
      ) => {
        await action({ restoreKey: { upsert } }, "family-1");
        return true;
      },
    );
    tokens.openRestoredSession.mockResolvedValue(SESSION);
    service = build({ RESTORE_KEY_ANDROID_CERTS: FakeAndroidPhone.CERT });
    phone = new FakeAndroidPhone();
  });

  afterEach(() => {
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  /** Registers the phone's key and serves it back from the database. */
  const registerPhone = async () => {
    const options = await service.registrationOptions("u1");
    await service.register("u1", "refresh", phone.create(options));
    const { create } = upsert.mock.calls[0][0] as {
      create: { credentialId: string; publicKey: Uint8Array };
    };
    findUnique.mockResolvedValue({ id: "key-1", ...create });
    return create;
  };

  describe("when not configured", () => {
    it.each<Record<string, string>>([
      {},
      { RESTORE_KEY_ANDROID_CERTS: "invalid" },
    ])("answers 404 everywhere (%p)", async (env) => {
      service = build(env);
      await expect(service.registrationOptions("u1")).rejects.toThrow(
        NotFoundException,
      );
      await expect(service.register("u1", "r", "{}")).rejects.toThrow(
        NotFoundException,
      );
      await expect(service.sessionOptions()).rejects.toThrow(NotFoundException);
      await expect(service.openSession("{}")).rejects.toThrow(
        NotFoundException,
      );
    });
  });

  describe("registration", () => {
    it("asks for a silent ES256 key and hands no personal data over", async () => {
      const options = JSON.parse(
        await service.registrationOptions("u1"),
      ) as Record<string, unknown>;
      expect(options).toMatchObject({
        rp: { name: "FFD Connect", id: "ffd.gabin-simond.fr" },
        user: {
          id: Buffer.from("u1").toString("base64url"),
          name: "FFD Connect",
          displayName: "FFD Connect",
        },
        pubKeyCredParams: [{ alg: -7, type: "public-key" }],
        attestation: "none",
        authenticatorSelection: {
          residentKey: "required",
          requireResidentKey: true,
          userVerification: "discouraged",
        },
      });
    });

    it("stores the public key of the current session", async () => {
      await registerPhone();
      expect(tokens.withLiveSession).toHaveBeenCalledWith(
        "u1",
        "refresh",
        expect.any(Function),
      );
      expect(upsert).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { familyId: "family-1" },
          create: {
            credentialId: phone.credentialId,
            publicKey: expect.any(Uint8Array),
            lastUsedAt: null,
            userId: "u1",
            familyId: "family-1",
          },
        }),
      );
    });

    it.each([
      "not json",
      "null",
      "{}",
      '{"id":1}',
      '{"id":"x"}',
      '{"id":"a\\u0000b"}',
      '{"id":"abcd"}',
    ])("refuses the malformed answer %p", async (answer) => {
      await expect(service.register("u1", "r", answer)).rejects.toThrow(
        BadRequestException,
      );
      expect(tokens.withLiveSession).not.toHaveBeenCalled();
    });

    it("refuses a challenge that is not text, without allocating it", async () => {
      const answer = JSON.parse(
        phone.create(await service.registrationOptions("u1")),
      ) as { response: { clientDataJSON: string } };
      const clientData = JSON.parse(
        Buffer.from(answer.response.clientDataJSON, "base64url").toString(),
      ) as object;
      answer.response.clientDataJSON = Buffer.from(
        JSON.stringify({ ...clientData, challenge: { length: 1e9 } }),
      ).toString("base64url");
      const started = Date.now();
      await expect(
        service.register("u1", "r", JSON.stringify(answer)),
      ).rejects.toThrow(BadRequestException);
      expect(Date.now() - started).toBeLessThan(1000);
    });

    it("refuses a challenge issued to another account", async () => {
      const options = await service.registrationOptions("u2");
      await expect(
        service.register("u1", "r", phone.create(options)),
      ).rejects.toThrow(BadRequestException);
    });

    it("refuses an app signed by someone else", async () => {
      const copy = new FakeAndroidPhone("CD".repeat(32));
      const options = await service.registrationOptions("u1");
      await expect(
        service.register("u1", "r", copy.create(options)),
      ).rejects.toThrow(BadRequestException);
    });

    it("answers 409, never 401, when the session moved on meanwhile", async () => {
      tokens.withLiveSession.mockResolvedValue(false);
      const options = await service.registrationOptions("u1");
      await expect(
        service.register("u1", "r", phone.create(options)),
      ).rejects.toThrow(ConflictException);
    });

    it("answers 409 for an identifier already taken, and lets other errors out", async () => {
      const options = await service.registrationOptions("u1");
      upsert.mockRejectedValueOnce(
        new Prisma.PrismaClientKnownRequestError("dup", {
          code: "P2002",
          clientVersion: "7",
        }),
      );
      await expect(
        service.register("u1", "r", phone.create(options)),
      ).rejects.toThrow(ConflictException);
      upsert.mockRejectedValueOnce(new Error("db down"));
      await expect(
        service.register("u1", "r", phone.create(options)),
      ).rejects.toThrow("db down");
    });

    it("forgets the key of a session", async () => {
      await service.forget("refresh");
      expect(tokens.deleteRestoreKeyOf).toHaveBeenCalledWith("refresh");
    });
  });

  describe("session", () => {
    it("opens a session for the phone that signs the challenge", async () => {
      await registerPhone();
      const options = await service.sessionOptions();
      expect(JSON.parse(options)).toMatchObject({
        rpId: "ffd.gabin-simond.fr",
        allowCredentials: [],
        userVerification: "discouraged",
      });
      await expect(service.openSession(phone.sign(options))).resolves.toBe(
        SESSION,
      );
      expect(tokens.openRestoredSession).toHaveBeenCalledWith(
        expect.objectContaining({ id: "key-1", userId: "u1" }),
        expect.any(Date),
      );
    });

    it("answers 401 for an unknown key", async () => {
      findUnique.mockResolvedValue(null);
      const options = await service.sessionOptions();
      await expect(service.openSession(phone.sign(options))).rejects.toThrow(
        UnauthorizedException,
      );
    });

    it("answers 401 for a signature made by another key", async () => {
      const stored = await registerPhone();
      const thief = new FakeAndroidPhone();
      findUnique.mockResolvedValue({ id: "key-1", ...stored });
      const answer = JSON.parse(
        thief.sign(await service.sessionOptions()),
      ) as Record<string, unknown>;
      await expect(
        service.openSession(
          JSON.stringify({
            ...answer,
            id: stored.credentialId,
            rawId: stored.credentialId,
          }),
        ),
      ).rejects.toThrow(UnauthorizedException);
      expect(tokens.openRestoredSession).not.toHaveBeenCalled();
    });

    it("answers 400, so the key is kept, for an expired challenge", async () => {
      await registerPhone();
      const answer = phone.sign(await service.sessionOptions());
      jest.useFakeTimers({
        now: Date.now() + 6 * 60_000,
        doNotFake: ["nextTick", "setImmediate", "queueMicrotask"],
      });
      await expect(service.openSession(answer)).rejects.toThrow(
        BadRequestException,
      );
    });

    it("answers 400 for a malformed answer", async () => {
      await expect(service.openSession("nope")).rejects.toThrow(
        BadRequestException,
      );
    });

    it("answers 400 for a replay and 401 once the session is over", async () => {
      await registerPhone();
      const answer = phone.sign(await service.sessionOptions());
      tokens.openRestoredSession.mockResolvedValueOnce("replayed");
      await expect(service.openSession(answer)).rejects.toThrow(
        BadRequestException,
      );
      tokens.openRestoredSession.mockResolvedValueOnce("over");
      await expect(service.openSession(answer)).rejects.toThrow(
        UnauthorizedException,
      );
    });
  });
});
