import { File } from "expo-file-system";
import type { ResultsArchive } from "./resultsImportApi";

/**
 * Opens the phone's file picker on zip archives (#786). Null when the club
 * closes it without choosing.
 */
export async function pickResultsArchive(): Promise<ResultsArchive | null> {
  const picked = await File.pickFileAsync({
    mimeTypes: ["application/zip", "application/x-zip-compressed"],
  });
  if (picked.canceled) return null;
  const { uri, name, size } = picked.result;
  return { uri, name, size };
}
