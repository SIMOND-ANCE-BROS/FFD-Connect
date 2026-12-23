import "reflect-metadata";
import { validate } from "./env.validation";

const VALID_BASE = {
  DATABASE_URL: "postgresql://user:pass@localhost:5432/db",
  JWT_SECRET: "a-very-long-secret-that-is-at-least-32-chars-long",
};

describe("validate (env.validation)", () => {
  describe("champs requis", () => {
    it("accepte une config minimale valide", () => {
      expect(() => validate(VALID_BASE)).not.toThrow();
    });

    it("lève une erreur si DATABASE_URL est absent", () => {
      const { DATABASE_URL: _, ...config } = VALID_BASE;
      expect(() => validate(config)).toThrow(
        "Erreur de validation des variables d'environnement",
      );
    });

    it("lève une erreur si JWT_SECRET est absent", () => {
      const { JWT_SECRET: _, ...config } = VALID_BASE;
      expect(() => validate(config)).toThrow(
        "Erreur de validation des variables d'environnement",
      );
    });

    it("lève une erreur si JWT_SECRET est trop court (< 32 caractères)", () => {
      expect(() =>
        validate({ ...VALID_BASE, JWT_SECRET: "trop-court" }),
      ).toThrow("JWT_SECRET must be at least 32 characters long for security");
    });
  });

  describe("signature des QR de licence (#168)", () => {
    it("démarre sans QR_SIGNING_SECRET ni QR_SIGNATURE_MODE", () => {
      const result = validate(VALID_BASE);
      expect(result.QR_SIGNING_SECRET).toBeUndefined();
      expect(result.QR_SIGNATURE_MODE).toBeUndefined();
    });

    it.each(["off", "warn", "enforce"])("accepte le mode '%s'", (mode) => {
      expect(
        validate({ ...VALID_BASE, QR_SIGNATURE_MODE: mode }).QR_SIGNATURE_MODE,
      ).toBe(mode);
    });

    it("refuse un mode inconnu", () => {
      expect(() =>
        validate({ ...VALID_BASE, QR_SIGNATURE_MODE: "strict" }),
      ).toThrow("Erreur de validation des variables d'environnement");
    });
  });

  describe("NODE_ENV", () => {
    it("accepte 'development'", () => {
      const result = validate({ ...VALID_BASE, NODE_ENV: "development" });
      expect(result.NODE_ENV).toBe("development");
    });

    it("accepte 'production'", () => {
      const result = validate({ ...VALID_BASE, NODE_ENV: "production" });
      expect(result.NODE_ENV).toBe("production");
    });

    it("accepte 'test'", () => {
      const result = validate({ ...VALID_BASE, NODE_ENV: "test" });
      expect(result.NODE_ENV).toBe("test");
    });

    it("lève une erreur pour une valeur invalide", () => {
      expect(() => validate({ ...VALID_BASE, NODE_ENV: "staging" })).toThrow(
        "Erreur de validation des variables d'environnement",
      );
    });

    it("utilise 'development' par défaut si absent", () => {
      const result = validate(VALID_BASE);
      expect(result.NODE_ENV).toBe("development");
    });
  });

  describe("PORT", () => {
    it("accepte un port valide", () => {
      const result = validate({ ...VALID_BASE, PORT: 4000 });
      expect(result.PORT).toBe(4000);
    });

    it("utilise 3000 par défaut si absent", () => {
      const result = validate(VALID_BASE);
      expect(result.PORT).toBe(3000);
    });

    it("lève une erreur pour un port trop bas (< 1)", () => {
      expect(() => validate({ ...VALID_BASE, PORT: 0 })).toThrow(
        "Erreur de validation des variables d'environnement",
      );
    });

    it("lève une erreur pour un port trop haut (> 65535)", () => {
      expect(() => validate({ ...VALID_BASE, PORT: 70000 })).toThrow(
        "Erreur de validation des variables d'environnement",
      );
    });

    it("coerce les chaînes en nombre via enableImplicitConversion", () => {
      const result = validate({ ...VALID_BASE, PORT: "8080" });
      expect(result.PORT).toBe(8080);
    });
  });

  describe("champs optionnels avec valeurs par défaut", () => {
    it("utilise 'localhost' pour REDIS_HOST par défaut", () => {
      const result = validate(VALID_BASE);
      expect(result.REDIS_HOST).toBe("localhost");
    });

    it("utilise 6379 pour REDIS_PORT par défaut", () => {
      const result = validate(VALID_BASE);
      expect(result.REDIS_PORT).toBe(6379);
    });

    it("utilise 100 pour FFD_ITEMS_PER_PAGE par défaut", () => {
      const result = validate(VALID_BASE);
      expect(result.FFD_ITEMS_PER_PAGE).toBe(100);
    });
  });

  describe("FFD_DEDUCE_EVENTS", () => {
    it.each(["true", "false"])("accepte %s", (value) => {
      expect(validate({ ...VALID_BASE, FFD_DEDUCE_EVENTS: value })).toEqual(
        expect.objectContaining({ FFD_DEDUCE_EVENTS: value }),
      );
    });

    it("refuse une autre valeur", () => {
      expect(() =>
        validate({ ...VALID_BASE, FFD_DEDUCE_EVENTS: "yes" }),
      ).toThrow("Erreur de validation des variables d'environnement");
    });
  });

  describe("champs optionnels sans valeur par défaut", () => {
    it("accepte CORS_ORIGINS défini", () => {
      const result = validate({
        ...VALID_BASE,
        CORS_ORIGINS: "http://localhost:3000",
      });
      expect(result.CORS_ORIGINS).toBe("http://localhost:3000");
    });

    it("accepte les credentials Firebase optionnels", () => {
      const result = validate({
        ...VALID_BASE,
        FIREBASE_PROJECT_ID: "my-project",
        FIREBASE_CLIENT_EMAIL: "sa@my-project.iam.gserviceaccount.com",
        FIREBASE_PRIVATE_KEY: "-----BEGIN PRIVATE KEY-----\n...",
      });
      expect(result.FIREBASE_PROJECT_ID).toBe("my-project");
    });

    it("accepte les credentials WDSF optionnels", () => {
      const result = validate({
        ...VALID_BASE,
        WDSF_API_KEY: "key",
        WDSF_USERNAME: "user",
        WDSF_PASSWORD: "pass",
      });
      expect(result.WDSF_API_KEY).toBe("key");
    });

    it("accepte SENTRY_DSN optionnel", () => {
      const result = validate({
        ...VALID_BASE,
        SENTRY_DSN: "https://examplePublicKey@o0.ingest.sentry.io/0",
      });
      expect(result.SENTRY_DSN).toBe(
        "https://examplePublicKey@o0.ingest.sentry.io/0",
      );
    });

    it("accepte HELLOASSO_WEBHOOK_SECRET optionnel", () => {
      const result = validate({
        ...VALID_BASE,
        HELLOASSO_WEBHOOK_SECRET: "whsec_123",
      });
      expect(result.HELLOASSO_WEBHOOK_SECRET).toBe("whsec_123");
    });

    it("accepte HELLOASSO_API_URL sur l'hôte sandbox (#404)", () => {
      const result = validate({
        ...VALID_BASE,
        HELLOASSO_API_URL: "https://api.helloasso-sandbox.com",
      });
      expect(result.HELLOASSO_API_URL).toBe(
        "https://api.helloasso-sandbox.com",
      );
    });

    it("refuse un HELLOASSO_API_URL hors HelloAsso (#404)", () => {
      expect(() =>
        validate({
          ...VALID_BASE,
          HELLOASSO_API_URL: "https://attacker.example.com",
        }),
      ).toThrow();
    });

    it("accepte HELLOASSO_SIGNATURE_KEY optionnel", () => {
      const result = validate({
        ...VALID_BASE,
        HELLOASSO_SIGNATURE_KEY: "partner-key",
      });
      expect(result.HELLOASSO_SIGNATURE_KEY).toBe("partner-key");
    });

    it("accepte APP_URL optionnel", () => {
      const result = validate({
        ...VALID_BASE,
        APP_URL: "https://app.ffd-connect.fr",
      });
      expect(result.APP_URL).toBe("https://app.ffd-connect.fr");
    });

    it("tolère GOOGLE_APPLICATION_CREDENTIALS, retirée du schéma", () => {
      // No longer declared on EnvironmentVariables: an environment that still
      // sets it must keep booting, the value passing through untouched.
      const result = validate({
        ...VALID_BASE,
        GOOGLE_APPLICATION_CREDENTIALS: "/path/to/creds.json",
      });
      expect(Object.entries(result)).toContainEqual([
        "GOOGLE_APPLICATION_CREDENTIALS",
        "/path/to/creds.json",
      ]);
    });

    it("accepte FIREBASE_SERVICE_ACCOUNT_PATH optionnel", () => {
      const result = validate({
        ...VALID_BASE,
        FIREBASE_SERVICE_ACCOUNT_PATH: "/path/to/firebase-sa.json",
      });
      expect(result.FIREBASE_SERVICE_ACCOUNT_PATH).toBe(
        "/path/to/firebase-sa.json",
      );
    });

    it("accepte FIREBASE_SERVICE_ACCOUNT_JSON optionnel", () => {
      const serviceAccount = JSON.stringify({
        project_id: "ffd-connect",
        client_email: "sa@ffd-connect.iam.gserviceaccount.com",
        private_key:
          "-----BEGIN PRIVATE KEY-----\nkey\n-----END PRIVATE KEY-----\n",
      });
      const result = validate({
        ...VALID_BASE,
        FIREBASE_SERVICE_ACCOUNT_JSON: serviceAccount,
      });
      expect(result.FIREBASE_SERVICE_ACCOUNT_JSON).toBe(serviceAccount);
    });

    it("accepte TRUST_PROXY_HOPS entier (converti depuis la chaîne d'env)", () => {
      const result = validate({ ...VALID_BASE, TRUST_PROXY_HOPS: "1" });
      expect(result.TRUST_PROXY_HOPS).toBe(1);
    });

    it.each(["-1", "11", "1.5", "true"])(
      "rejette TRUST_PROXY_HOPS=%s",
      (value) => {
        expect(() =>
          validate({ ...VALID_BASE, TRUST_PROXY_HOPS: value }),
        ).toThrow("Erreur de validation des variables d'environnement");
      },
    );

    it("accepte ENABLE_IP_BLACKLIST optionnel", () => {
      const result = validate({
        ...VALID_BASE,
        ENABLE_IP_BLACKLIST: "true",
      });
      expect(result.ENABLE_IP_BLACKLIST).toBe("true");
    });
  });

  describe("retourne une instance typée", () => {
    it("retourne tous les champs attendus sur un config complet", () => {
      const result = validate({
        ...VALID_BASE,
        NODE_ENV: "production",
        PORT: 8080,
        REDIS_HOST: "redis-host",
        REDIS_PORT: 6380,
        CORS_ORIGINS: "https://app.example.com",
        GITHUB_TOKEN: "ghp_xxx",
        GITHUB_OWNER: "my-org",
        GITHUB_REPO: "my-repo",
        FRONTEND_URL: "https://app.example.com",
      });

      expect(result).toMatchObject({
        NODE_ENV: "production",
        PORT: 8080,
        DATABASE_URL: VALID_BASE.DATABASE_URL,
        JWT_SECRET: VALID_BASE.JWT_SECRET,
        REDIS_HOST: "redis-host",
        REDIS_PORT: 6380,
        CORS_ORIGINS: "https://app.example.com",
        GITHUB_TOKEN: "ghp_xxx",
      });
    });
  });

  describe("clé de chiffrement des secrets (#389)", () => {
    // 32 octets à zéro : valeur de test, jamais une vraie clé.
    const KEY = Buffer.alloc(32).toString("base64");

    it("démarre sans clé (chiffrement désactivé)", () => {
      const result = validate(VALID_BASE);
      expect(result.SECRETS_ENCRYPTION_KEY).toBeUndefined();
    });

    it("démarre avec une clé vide (équivaut à l'absence)", () => {
      expect(() =>
        validate({ ...VALID_BASE, SECRETS_ENCRYPTION_KEY: "" }),
      ).not.toThrow();
    });

    it("accepte une clé base64 de 32 octets et une clé précédente", () => {
      expect(() =>
        validate({
          ...VALID_BASE,
          SECRETS_ENCRYPTION_KEY: KEY,
          SECRETS_ENCRYPTION_KEY_PREVIOUS: `${KEY}\n`,
        }),
      ).not.toThrow();
    });

    it.each([
      ["trop courte", Buffer.alloc(16).toString("base64")],
      ["pas du base64", "x".repeat(43) + "!"],
    ])("refuse une clé %s", (_label, value) => {
      expect(() =>
        validate({ ...VALID_BASE, SECRETS_ENCRYPTION_KEY: value }),
      ).toThrow("must be a base64-encoded 32-byte key");
      expect(() =>
        validate({ ...VALID_BASE, SECRETS_ENCRYPTION_KEY_PREVIOUS: value }),
      ).toThrow("must be a base64-encoded 32-byte key");
    });
  });

  describe("WDSF_HIDDEN_MINS", () => {
    it.each(["", "10012345", "10012345, 10012346,"])("accepts %p", (value) => {
      expect(() =>
        validate({ ...VALID_BASE, WDSF_HIDDEN_MINS: value }),
      ).not.toThrow();
    });

    it.each(["10 012 345", "10012345;10012346", "Dupont"])(
      "refuses %p",
      (value) => {
        expect(() =>
          validate({ ...VALID_BASE, WDSF_HIDDEN_MINS: value }),
        ).toThrow("WDSF_HIDDEN_MINS");
      },
    );
  });
});
