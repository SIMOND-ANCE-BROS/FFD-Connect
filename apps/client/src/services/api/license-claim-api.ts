// Side-effect: configures the generated OpenAPI client (baseUrl + auth + refresh).
import "../../api/client";
import {
  licenseClaimControllerGetMine,
  type LicenseClaimDto,
} from "../../api/generated";
import { getAccessToken } from "../../api/tokenStore";
import { BACKEND_URL } from "../../config";
import { appendPhoto } from "./appendPhoto";
import { type GeneratedResult, runWithBody } from "./generated-call";

export type { LicenseClaimDto };

const FILE_NAME = "attestation.jpg";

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
  await appendPhoto(form, "document", photoUri, FILE_NAME);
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
