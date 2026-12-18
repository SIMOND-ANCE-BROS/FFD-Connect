import {
  cacheDirectory,
  deleteAsync,
  documentDirectory,
} from "expo-file-system/legacy";
import { createLogger } from "../../../utils/logger";

const logger = createLogger("accountImages");

/**
 * Where expo-image-picker copies each picked image (in the app's cache): every
 * selection leaves its own copy there, earlier ones included.
 */
const IMAGE_PICKER_DIR = "ImagePicker/";

/**
 * Where expo-image-manipulator writes each photo compressed before upload
 * (#25): licence photo, renewal documents (medical certificate), bug report.
 */
const IMAGE_MANIPULATOR_DIR = "ImageManipulator/";

/**
 * A file in the app's own folders, never a gallery original, a URL, nor a
 * folder (a corrupted URI equal to a root folder must not wipe it).
 */
function isAppFile(uri: string | undefined): uri is string {
  if (!uri || uri.endsWith("/") || /\.\.|%2e/i.test(uri)) return false;
  return [documentDirectory, cacheDirectory].some(
    (dir) => !!dir && uri.length > dir.length && uri.startsWith(dir),
  );
}

/**
 * Account deleted (#936): the local images of the account (licence photo,
 * club logo — the photo of a licensee, maybe a minor), every image picker
 * copy and every compressed copy. The stored URI may point at an older app container after an update,
 * hence the picker folder too. Never throws.
 */
export async function deleteAccountImages(
  uris: readonly (string | undefined)[],
): Promise<void> {
  const targets = uris.filter(isAppFile);
  if (cacheDirectory) {
    targets.push(
      `${cacheDirectory}${IMAGE_PICKER_DIR}`,
      `${cacheDirectory}${IMAGE_MANIPULATOR_DIR}`,
    );
  }
  for (const uri of targets) {
    try {
      await deleteAsync(uri, { idempotent: true });
    } catch (error) {
      logger.warn("Account image deletion failed", error);
    }
  }
}
