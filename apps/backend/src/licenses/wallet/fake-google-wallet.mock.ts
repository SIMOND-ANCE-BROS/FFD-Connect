import { generateKeyPairSync } from "crypto";
import { JwtService } from "@nestjs/jwt";
import {
  GOOGLE_TOKEN_URL,
  GOOGLE_WALLET_API,
  GOOGLE_WALLET_SAVE_URL,
} from "./google-wallet.client";

/** Throwaway key pair and fictitious ids, never a real account. */
const keys = generateKeyPairSync("rsa", {
  modulusLength: 2048,
  publicKeyEncoding: { type: "spki", format: "pem" },
  privateKeyEncoding: { type: "pkcs8", format: "pem" },
});
export const TEST_ISSUER_ID = "1234567890123456789";
export const TEST_CLIENT_EMAIL = "wallet@example.iam.gserviceaccount.com";

export function testGoogleWalletEnv(): Record<string, string> {
  return {
    WALLET_GOOGLE_ISSUER_ID: TEST_ISSUER_ID,
    WALLET_GOOGLE_SERVICE_ACCOUNT_JSON: JSON.stringify({
      client_email: TEST_CLIENT_EMAIL,
      private_key: keys.privateKey,
    }),
  };
}

interface SaveToken {
  iss: string;
  aud: string;
  typ: string;
  iat: number;
  payload: { genericObjects: { id: string; classId: string }[] };
}

/** Checks the signature of a link and returns what it carries. */
export function readSaveUrl(url: string): SaveToken {
  const prefix = `${GOOGLE_WALLET_SAVE_URL}/`;
  if (!url.startsWith(prefix)) throw new Error(`Unexpected link ${url}`);
  return new JwtService({}).verify<SaveToken>(url.slice(prefix.length), {
    publicKey: keys.publicKey,
    algorithms: ["RS256"],
    audience: "google",
  });
}

/**
 * In-memory stand-in for Google's API, to use as `fetch`: like the real one,
 * it refuses a bad signature, an unknown class and a duplicate id.
 */
export class FakeGoogleWallet {
  readonly classes = new Map<string, unknown>();
  readonly objects = new Map<string, Record<string, unknown>>();
  readonly calls: string[] = [];
  /** Forced answers: `"METHOD resource"` to a status, or `"hang"`. */
  readonly failures = new Map<string, number | "hang">();

  readonly fetch = async (
    url: string | URL | Request,
    init: RequestInit = {},
  ): Promise<Response> => {
    const target = url instanceof Request ? url.url : url.toString();
    const method = init.method ?? "GET";
    const [resource, id] =
      target === GOOGLE_TOKEN_URL
        ? ["token"]
        : target.replace(`${GOOGLE_WALLET_API}/`, "").split("/");
    const step = `${method} ${resource}`;
    this.calls.push(step);

    const failure = this.failures.get(step);
    if (failure === "hang") return new Promise<Response>(() => {});
    if (failure) return this.answer(failure);

    if (resource === "token") return this.token(init.body as URLSearchParams);
    const headers = init.headers as Record<string, string>;
    if (headers.Authorization !== "Bearer fake-token") return this.answer(401);

    const body = JSON.parse(init.body as string) as Record<string, unknown>;
    const key = body.id as string;
    if (resource === "genericClass") {
      if (this.classes.has(key)) return this.answer(409);
      this.classes.set(key, body);
      return this.answer(200);
    }
    if (method === "PUT") {
      if (!this.objects.has(decodeURIComponent(id))) return this.answer(404);
    } else {
      if (this.objects.has(key)) return this.answer(409);
      if (!this.classes.has(body.classId as string)) return this.answer(400);
    }
    this.objects.set(key, body);
    return this.answer(200);
  };

  private token(form: URLSearchParams): Response {
    new JwtService({}).verify(form.get("assertion") ?? "", {
      publicKey: keys.publicKey,
      algorithms: ["RS256"],
      audience: GOOGLE_TOKEN_URL,
      issuer: TEST_CLIENT_EMAIL,
    });
    return this.answer(200, { access_token: "fake-token" });
  }

  private answer(status: number, body: object = {}): Response {
    return new Response(JSON.stringify(body), { status });
  }
}
