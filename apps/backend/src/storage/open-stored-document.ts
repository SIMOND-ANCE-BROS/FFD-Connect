import {
  type Logger,
  NotFoundException,
  ServiceUnavailableException,
} from "@nestjs/common";
import { extname } from "path";
import type { Readable } from "stream";
import type { CircuitBreakerService } from "../common/circuit-breaker/circuit-breaker.service";
import { getErrorMessage } from "../utils/error.utils";
import { withTimeout } from "../utils/timeout.utils";
import type { BlobStorageService } from "./blob-storage.service";

/** Opening a document stream from Blob Storage (ADR-0009). */
export const STORED_DOCUMENT_DOWNLOAD_TIMEOUT_MS = 10_000;

/** Content types a document may be served with (upload allowlist). */
const CONTENT_TYPES: Readonly<Record<string, string>> = {
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".png": "image/png",
  ".pdf": "application/pdf",
};

export interface StoredDocumentFile {
  stream: Readable;
  contentType: string;
}

interface StoredDocumentDeps {
  blobStorage: BlobStorageService;
  circuitBreaker: CircuitBreakerService;
  logger: Logger;
}

/**
 * Opens a document of the uploads container for an administrator (renewal
 * documents #266, licence attestations #987). 404 when the file is gone, 503
 * when the storage does not answer. The caller checks the rights and writes
 * the audit trace BEFORE calling.
 */
export async function openStoredDocument(
  deps: StoredDocumentDeps,
  blobName: string,
): Promise<StoredDocumentFile> {
  let stream: Readable | null;
  try {
    stream = await deps.circuitBreaker.fire("azure-blob", () =>
      downloadWithTimeout(deps.blobStorage, blobName),
    );
  } catch (error) {
    // Opaque reference only: no user id, no document content.
    deps.logger.warn(
      `Document download failed for "${blobName}": ${getErrorMessage(error)}`,
    );
    throw new ServiceUnavailableException(
      "Stockage des documents momentanément indisponible, réessayez dans un instant.",
    );
  }
  if (!stream) throw new NotFoundException("Fichier indisponible");
  return {
    stream,
    contentType:
      CONTENT_TYPES[extname(blobName).toLowerCase()] ??
      "application/octet-stream",
  };
}

/**
 * Download behind the shared `azure-blob` breaker:
 * - a missing blob resolves to null INSIDE the breaker, so a few missing
 *   files cannot open it for every blob read (music streaming included);
 * - if the timeout fires first, the stream that arrives later is destroyed
 *   instead of leaking an open connection to the storage.
 */
async function downloadWithTimeout(
  blobStorage: BlobStorageService,
  blobName: string,
): Promise<Readable | null> {
  const download = blobStorage
    .downloadStream(blobName, blobStorage.getUploadsContainer())
    .catch((error: unknown) => {
      if (isNotFound(error)) return null;
      throw error;
    });
  try {
    return await withTimeout(
      download,
      STORED_DOCUMENT_DOWNLOAD_TIMEOUT_MS,
      "blob download (document)",
    );
  } catch (error) {
    void download.then(
      (late) => late?.destroy(),
      () => undefined,
    );
    throw error;
  }
}

function isNotFound(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "statusCode" in error &&
    (error as { statusCode?: unknown }).statusCode === 404
  );
}
