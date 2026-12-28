import {
  appleWalletControllerCreateDownloadLink,
  type AppleWalletPassLinkDto,
  googleWalletControllerCreateSaveLink,
} from "../../api/generated";
import { BACKEND_URL } from "../../config";
import { ERROR_MESSAGES } from "../../constants/errorMessages";
import {
  HttpError,
  type HttpErrorData,
  httpErrorFromBody,
  httpGet,
  httpPost,
} from "../../utils/httpInterceptor";
import { appendFile } from "./appendFile";

/**
 * Error of a refused renewal-document upload (file type, size, request no
 * longer a draft…). Should a refusal ever describe the document's content,
 * which may be health data (#225), its text lands in `userMessage` for
 * display, never in the error's `message`, which is what logs and Sentry read.
 */
async function uploadError(response: Response): Promise<HttpError> {
  const body = (await response.json().catch(() => null)) as HttpErrorData;
  return httpErrorFromBody(
    response.status,
    response.statusText,
    body,
    `Upload failed ${response.status}`,
  );
}

export type LicenseRenewalStatus =
  | "DRAFT"
  | "PENDING"
  | "APPROVED"
  | "REJECTED";
export type LicenseRenewalDocumentType =
  | "MEDICAL_CERTIFICATE"
  | "LICENSE_CERTIFICATE";

export interface LicenseRenewalDocument {
  id: string;
  requestId: string;
  type: LicenseRenewalDocumentType;
  filePath: string;
  /**
   * Fields read on the document, as whitelisted by the server (#224) — the
   * raw certificate text is never returned.
   */
  ocrData?: {
    isApte?: boolean;
    date?: string;
    doctorName?: string;
    licenseNumber?: string;
    expiryDate?: string;
  } | null;
  createdAt: string;
}

/** Codes of a refusal, as the API defines them (RENEWAL_REJECTION_REASONS). */
export type RenewalRejectionReason =
  | "ILLEGIBLE"
  | "INCOMPLETE"
  | "CERTIFICATE_TOO_OLD"
  | "NOT_A_MEDICAL_CERTIFICATE"
  | "IDENTITY_MISMATCH"
  | "LICENSE_MISMATCH"
  | "MEDICAL_RESTRICTION"
  | "OTHER";

export interface LicenseRenewalRequest {
  id: string;
  userId: string;
  status: LicenseRenewalStatus;
  createdAt: string;
  updatedAt: string;
  /**
   * Decision shown to the licensee (#268). Optional: absent from requests
   * served by an older backend and from the store-review simulation.
   */
  submittedAt?: string | null;
  /** Kept as a string: a code added server-side later must not break parsing. */
  rejectionReason?: string | null;
  /** Free comment of the federation; erased by the retention purge. */
  reviewComment?: string | null;
  documents: LicenseRenewalDocument[];
}

export type { AppleWalletPassLinkDto };

/**
 * Failure of an "Add to Apple / Google Wallet" link request (#163, #166).
 *
 * `message` is already written for the user (French); `status` is the HTTP
 * code, `undefined` when no response came back (network).
 */
export class WalletLinkError extends Error {
  readonly status: number | undefined;

  constructor(message: string, status: number | undefined) {
    super(message);
    this.name = "WalletLinkError";
    this.status = status;
  }
}

type WalletName = "Apple Wallet" | "Google Wallet";

export const WALLET_NETWORK_ERROR =
  "Connexion impossible. Vérifiez votre réseau et réessayez.";
export const walletGenericError = (wallet: WalletName): string =>
  `L'ajout à ${wallet} a échoué. Réessayez.`;

const walletMessages = (
  wallet: WalletName,
): Partial<Record<number, string>> => ({
  404: "Aucune licence n'est associée à votre compte.",
  422: `Votre licence est expirée : renouvelez-la pour l'ajouter à ${wallet}.`,
  429: "Trop de tentatives. Patientez une minute avant de réessayer.",
  503: `L'ajout à ${wallet} est momentanément indisponible. Réessayez plus tard.`,
});

/** Builds the user-facing error from the response status (absent = network). */
function toWalletLinkError(
  wallet: WalletName,
  status: number | undefined,
): WalletLinkError {
  const message =
    status === undefined
      ? WALLET_NETWORK_ERROR
      : (walletMessages(wallet)[status] ?? walletGenericError(wallet));
  return new WalletLinkError(message, status);
}

/** Runs a link request, turning every failure into a {@link WalletLinkError}. */
async function requestWalletLink<T>(
  wallet: WalletName,
  request: () => Promise<{
    data: T | undefined;
    error: unknown;
    response?: Response;
  }>,
): Promise<T> {
  let result: Awaited<ReturnType<typeof request>>;
  try {
    result = await request();
  } catch {
    throw toWalletLinkError(wallet, undefined);
  }
  if (result.error !== undefined || result.data === undefined) {
    throw toWalletLinkError(wallet, result.response?.status);
  }
  return result.data;
}

/** The only links the app opens for Google: its own "save" page. */
const GOOGLE_WALLET_URL =
  /^https:\/\/pay\.google\.com\/gp\/v\/save\/[A-Za-z0-9_.-]+$/;

/** The only shape of `path` the app accepts: the one-time download route. */
const APPLE_WALLET_PATH =
  /^\/?(licenses\/wallet\/apple\/[A-Za-z0-9_-]{32,128})$/;

/**
 * Rebuilds the `.pkpass` download URL from the server's relative `path` and
 * the app's own configured API URL. The absolute `url` of the response is
 * deliberately ignored (defense in depth): Safari only ever opens our API
 * host, whatever a tampered or misconfigured response says.
 */
export function buildAppleWalletPassUrl(
  path: string,
  apiUrl: string = BACKEND_URL,
): string {
  const match = APPLE_WALLET_PATH.exec(path);
  if (!match || !/^https?:\/\//.test(apiUrl)) {
    throw new WalletLinkError(walletGenericError("Apple Wallet"), undefined);
  }
  return `${apiUrl.replace(/\/+$/, "")}/${match[1]}`;
}

export const LicenseApi = {
  /**
   * Asks for a short-lived download link (a few downloads at most) to the
   * Apple Wallet pass of the signed-in user's license (#163), and returns the
   * URL to open in the browser, rebuilt from the app's API URL.
   */
  async createAppleWalletPassUrl(): Promise<string> {
    const { path } = await requestWalletLink("Apple Wallet", () =>
      appleWalletControllerCreateDownloadLink(),
    );
    return buildAppleWalletPassUrl(path);
  },

  /**
   * Stores the signed-in user's license pass at Google (or updates it) and
   * returns Google's page that adds it to their wallet (#166).
   */
  async createGoogleWalletPassUrl(): Promise<string> {
    const { url } = await requestWalletLink("Google Wallet", () =>
      googleWalletControllerCreateSaveLink(),
    );
    if (!GOOGLE_WALLET_URL.test(url)) {
      throw new WalletLinkError(walletGenericError("Google Wallet"), undefined);
    }
    return url;
  },

  async getMyLicense<T = unknown>(token: string): Promise<T> {
    return httpGet(`${BACKEND_URL}/licenses/my`, {
      headers: { Authorization: `Bearer ${token}` },
      errorMessage: ERROR_MESSAGES.LOADING_FAILED,
      logErrors: true,
    });
  },

  async startRenewalRequest(token: string): Promise<LicenseRenewalRequest> {
    return httpPost<LicenseRenewalRequest>(
      `${BACKEND_URL}/licenses/renewal/start`,
      {},
      {
        headers: { Authorization: `Bearer ${token}` },
        errorMessage: ERROR_MESSAGES.OPERATION_FAILED,
        logErrors: true,
      },
    );
  },

  async getMyRenewalRequest(
    token: string,
  ): Promise<LicenseRenewalRequest | null> {
    const data = await httpGet<LicenseRenewalRequest | null>(
      `${BACKEND_URL}/licenses/renewal/my`,
      {
        headers: { Authorization: `Bearer ${token}` },
        errorMessage: ERROR_MESSAGES.LOADING_FAILED,
        logErrors: true,
      },
    );
    return data ?? null;
  },

  async uploadRenewalDocument(
    token: string,
    requestId: string,
    type: "MEDICAL_CERTIFICATE" | "LICENSE_CERTIFICATE",
    fileUri: string,
  ): Promise<LicenseRenewalRequest> {
    const uploadUrl = `${BACKEND_URL}/licenses/renewal/${requestId}/documents`;

    const formData = new FormData();
    formData.append("type", type);
    await appendFile(formData, "document", fileUri, "document.jpg");

    const response = await fetch(uploadUrl, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}` },
      body: formData,
    });
    if (!response.ok) {
      throw await uploadError(response);
    }
    return response.json() as Promise<LicenseRenewalRequest>;
  },

  async submitRenewalRequest(
    token: string,
    requestId: string,
  ): Promise<LicenseRenewalRequest> {
    return httpPost<LicenseRenewalRequest>(
      `${BACKEND_URL}/licenses/renewal/${requestId}/submit`,
      {},
      {
        headers: { Authorization: `Bearer ${token}` },
        errorMessage: ERROR_MESSAGES.OPERATION_FAILED,
        logErrors: true,
      },
    );
  },
};
