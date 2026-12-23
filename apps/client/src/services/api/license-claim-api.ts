import { readAsStringAsync as fsReadAsStringAsync } from "expo-file-system/legacy";
import { Platform } from "react-native";
// Side-effect: configures the generated OpenAPI client (baseUrl + auth + refresh).
import "../../api/client";
import {
  licenseClaimControllerGetMine,
  type LicenseClaimDto,
} from "../../api/generated";
import { getAccessToken } from "../../api/tokenStore";
import { BACKEND_URL } from "../../config";
import { type GeneratedResult, runWithBody } from "./generated-call";

export type { LicenseClaimDto };

const FILE_NAME = "attestation.jpg";

/** The photo as a multipart part: a Blob on the web, a file URI on a phone. */
async function appendPhoto(form: FormData, uri: string): Promise<void> {
  if (Platform.OS !== "web") {
    form.append("document", { uri, type: "image/jpeg", name: FILE_NAME });
    return;
  }
  const base64 = await fsReadAsStringAsync(uri.replace("file://", ""), {
    encoding: "base64",
  });
  const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
  const blob = new Blob([bytes as unknown as string], {
    type: "image/jpeg",
    lastModified: Date.now(),
  });
  (form as FormData & { append(n: string, v: Blob, f: string): void }).append(
    "document",
    blob,
    FILE_NAME,
  );
}

/**
 * Written by hand: the generated client turns a React Native file object into
 * JSON text instead of a file part.
 */
async function postProof(
  licenseNumber: string,
  photoUri: string,
): Promise<GeneratedResult<LicenseClaimDto>> {
  const form = new FormData();
  form.append("licenseNumber", licenseNumber);
  await appendPhoto(form, photoUri);
  const token = await getAccessToken();
  const response = await fetch(`${BACKEND_URL}/licenses/claim`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token ?? ""}` },
    body: form,
  });
  const body: unknown = await response.json().catch(() => null);
  return response.ok
    ? { data: body as LicenseClaimDto, response }
    : { error: body, response };
}

/** « Cette licence est à moi » (#987): proof that a licence is the account's. */
export const LicenseClaimApi = {
  getMine: () =>
    runWithBody<LicenseClaimDto>(() => licenseClaimControllerGetMine()),

  submit: (licenseNumber: string, photoUri: string) =>
    runWithBody<LicenseClaimDto>(() => postProof(licenseNumber, photoUri)),
};
