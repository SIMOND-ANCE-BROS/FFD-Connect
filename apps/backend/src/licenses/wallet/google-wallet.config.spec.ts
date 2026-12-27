import { generateKeyPairSync } from "crypto";
import { testGoogleWalletEnv } from "./fake-google-wallet.mock";
import { loadGoogleWalletConfig } from "./google-wallet.config";

const load = (env: Record<string, string>) =>
  loadGoogleWalletConfig((key) => env[key]);

describe("loadGoogleWalletConfig", () => {
  const env = testGoogleWalletEnv();

  it("accepts an issuer id and a service account key", () => {
    expect(load(env)).toMatchObject({
      enabled: true,
      credentials: { issuerId: env.WALLET_GOOGLE_ISSUER_ID },
    });
  });

  it("is simply off when nothing is set", () => {
    expect(load({})).toEqual({
      enabled: false,
      reason: "not configured",
      notConfigured: true,
    });
  });

  const ecKey = generateKeyPairSync("ec", {
    namedCurve: "P-256",
    publicKeyEncoding: { type: "spki", format: "pem" },
    privateKeyEncoding: { type: "pkcs8", format: "pem" },
  }).privateKey;

  it.each([
    ["no issuer", { WALLET_GOOGLE_ISSUER_ID: "" }, "ISSUER_ID"],
    ["no key", { WALLET_GOOGLE_SERVICE_ACCOUNT_JSON: " " }, "JSON"],
    ["a bad issuer", { WALLET_GOOGLE_ISSUER_ID: "abc" }, "numeric"],
    ["bad JSON", { WALLET_GOOGLE_SERVICE_ACCOUNT_JSON: "{oops" }, "valid"],
    ["null", { WALLET_GOOGLE_SERVICE_ACCOUNT_JSON: "null" }, "valid"],
    [
      "no private key",
      { WALLET_GOOGLE_SERVICE_ACCOUNT_JSON: '{"client_email":"a@b.c"}' },
      "valid",
    ],
    [
      "a key that is not RSA",
      {
        WALLET_GOOGLE_SERVICE_ACCOUNT_JSON: JSON.stringify({
          client_email: "a@b.c",
          private_key: ecKey,
        }),
      },
      "valid",
    ],
  ])("is off with %s, without leaking any value", (_, change, expected) => {
    const config = load({ ...env, ...change });
    expect(config).toMatchObject({ enabled: false, notConfigured: false });
    const reason = config.enabled ? "" : config.reason;
    expect(reason).toContain(expected);
    expect(reason).not.toMatch(/PRIVATE KEY|oops|a@b\.c|abc/);
  });
});
