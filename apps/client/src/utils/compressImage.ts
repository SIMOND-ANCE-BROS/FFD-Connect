import { ImageManipulator, SaveFormat } from "expo-image-manipulator";
import type { ImagePickerAsset } from "expo-image-picker";
import { createLogger } from "./logger";

const logger = createLogger("compressImage");

/**
 * Longest side of a photo sent to the server (#25). A phone photo is 4000 px
 * wide and weighs 3-5 MB; at 1600 px a scanned certificate stays readable for
 * a club or federation reviewer and weighs a few hundred KB.
 */
export const UPLOAD_MAX_DIMENSION = 1600;

/** Longest side of the licence photo, only shown as a small avatar. */
export const AVATAR_MAX_DIMENSION = 1024;

/** JPEG quality of the re-encoded photo (0-1). */
export const JPEG_QUALITY = 0.7;

/**
 * Shrinks a picked photo before it is sent or stored: longest side capped to
 * `maxDimension` (never enlarged), re-encoded as JPEG (an iPhone HEIC becomes
 * a JPEG, which is what the upload already declares). On any failure the
 * original asset is returned: the photo is still sent, only bigger.
 */
export async function compressPickedImage(
  asset: ImagePickerAsset,
  maxDimension: number = UPLOAD_MAX_DIMENSION,
): Promise<ImagePickerAsset> {
  try {
    const context = ImageManipulator.manipulate(asset.uri);
    const longest = Math.max(asset.width, asset.height);
    if (longest > maxDimension) {
      context.resize(
        asset.width >= asset.height
          ? { width: maxDimension }
          : { height: maxDimension },
      );
    }
    const rendered = await context.renderAsync();
    const result = await rendered.saveAsync({
      compress: JPEG_QUALITY,
      format: SaveFormat.JPEG,
    });
    return {
      ...asset,
      uri: result.uri,
      width: result.width,
      height: result.height,
      mimeType: "image/jpeg",
      fileName: asset.fileName
        ? asset.fileName.replace(/\.[^.]*$/, "") + ".jpg"
        : asset.fileName,
      fileSize: undefined,
    };
  } catch (error) {
    logger.warn("Compression failed, sending the original photo", error);
    return asset;
  }
}
