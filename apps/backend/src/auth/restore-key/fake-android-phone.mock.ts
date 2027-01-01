import { isoCBOR } from "@simplewebauthn/server/helpers";
import * as crypto from "crypto";

const sha256 = (data: string | Buffer) =>
  crypto.createHash("sha256").update(data).digest();

/**
 * Plays Google Play services in tests (#1557): creates a restore key and signs
 * challenges as documented by Android (ES256, user present but not verified,
 * counter always 0, origin = signing certificate of the app).
 */
export class FakeAndroidPhone {
  /** Fingerprint as the Play Console shows it. */
  static readonly CERT = Array(32).fill("AB").join(":");

  private readonly keys = crypto.generateKeyPairSync("ec", {
    namedCurve: "P-256",
  });
  readonly credentialId = crypto.randomBytes(32).toString("base64url");

  constructor(private readonly cert: string = FakeAndroidPhone.CERT) {}

  private clientData(type: string, challenge: string): Buffer {
    const hash = Buffer.from(this.cert.replace(/:/g, ""), "hex");
    return Buffer.from(
      JSON.stringify({
        type,
        challenge,
        origin: `android:apk-key-hash:${hash.toString("base64url")}`,
        androidPackageName: "fr.ffdanse.connect.test",
      }),
    );
  }

  /** Flags: user present (0x01), backup eligible (0x08), key data (0x40). */
  private authenticatorData(
    rpId: string,
    flags: number,
    rest = Buffer.alloc(0),
  ) {
    return Buffer.concat([
      sha256(rpId),
      Buffer.from([flags]),
      Buffer.alloc(4),
      rest,
    ]);
  }

  /** `createCredential()`: the answer to the registration options. */
  create(optionsJson: string): string {
    const options = JSON.parse(optionsJson) as {
      challenge: string;
      rp: { id: string };
    };
    const jwk = this.keys.publicKey.export({ format: "jwk" });
    const coseKey = isoCBOR.encode(
      new Map<number, number | Uint8Array>([
        [1, 2],
        [3, -7],
        [-1, 1],
        [-2, new Uint8Array(Buffer.from(jwk.x!, "base64url"))],
        [-3, new Uint8Array(Buffer.from(jwk.y!, "base64url"))],
      ]),
    );
    const id = Buffer.from(this.credentialId, "base64url");
    const idLength = Buffer.alloc(2);
    idLength.writeUInt16BE(id.length);
    const authData = this.authenticatorData(
      options.rp.id,
      0x01 | 0x08 | 0x40,
      Buffer.concat([Buffer.alloc(16), idLength, id, coseKey]),
    );
    const attestationObject = isoCBOR.encode(
      new Map<string, string | Uint8Array | Map<string, never>>([
        ["fmt", "none"],
        ["attStmt", new Map<string, never>()],
        ["authData", new Uint8Array(authData)],
      ]),
    );
    return JSON.stringify({
      id: this.credentialId,
      rawId: this.credentialId,
      type: "public-key",
      clientExtensionResults: {},
      response: {
        clientDataJSON: this.clientData(
          "webauthn.create",
          options.challenge,
        ).toString("base64url"),
        attestationObject: Buffer.from(attestationObject).toString("base64url"),
      },
    });
  }

  /** `getCredential()`: the signed challenge. */
  sign(optionsJson: string): string {
    const options = JSON.parse(optionsJson) as {
      challenge: string;
      rpId: string;
    };
    const clientData = this.clientData("webauthn.get", options.challenge);
    const authData = this.authenticatorData(options.rpId, 0x01 | 0x08);
    return JSON.stringify({
      id: this.credentialId,
      rawId: this.credentialId,
      type: "public-key",
      clientExtensionResults: {},
      response: {
        clientDataJSON: clientData.toString("base64url"),
        authenticatorData: authData.toString("base64url"),
        signature: crypto
          .sign(
            "sha256",
            Buffer.concat([authData, sha256(clientData)]),
            this.keys.privateKey,
          )
          .toString("base64url"),
      },
    });
  }
}
