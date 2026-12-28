import { BadRequestException } from "@nestjs/common";

const INVALID_PHOTO = "Photo illisible : envoyez une image JPEG.";

/** Segments without a length: TEM, RSTn, SOI, EOI. */
const isStandalone = (marker: number): boolean =>
  marker === 0x01 || (marker >= 0xd0 && marker <= 0xd9);

/**
 * Metadata a photo must lose before anybody sees it: APP1 to APP15 (EXIF and
 * its GPS position, XMP, IPTC, embedded thumbnails) and comments. APP0 (JFIF),
 * APP2 (colour profile) and APP14 (Adobe colour transform) change how the
 * picture is drawn, and are kept.
 */
const isMetadata = (marker: number): boolean =>
  marker === 0xfe ||
  (marker >= 0xe1 && marker <= 0xef && marker !== 0xe2 && marker !== 0xee);

/**
 * Returns the JPEG without its metadata (#8). Refuses what is not a JPEG,
 * whatever the declared type. What follows the end of the image is dropped.
 */
export function stripJpegMetadata(input: Buffer): Buffer {
  if (input.length < 4 || input.readUInt16BE(0) !== 0xffd8) {
    throw new BadRequestException(INVALID_PHOTO);
  }
  const kept: Buffer[] = [input.subarray(0, 2)];
  let offset = 2;
  while (offset + 4 <= input.length) {
    if (input[offset] !== 0xff) break;
    const marker = input[offset + 1];
    if (marker === 0xff) {
      offset += 1; // padding
      continue;
    }
    if (isStandalone(marker)) break;
    const end = offset + 2 + input.readUInt16BE(offset + 2);
    if (end > input.length) break;
    if (marker === 0xda) {
      const eoi = input.lastIndexOf(Buffer.from([0xff, 0xd9]));
      if (eoi < end) break;
      kept.push(input.subarray(offset, eoi + 2));
      return Buffer.concat(kept);
    }
    if (!isMetadata(marker)) kept.push(input.subarray(offset, end));
    offset = end;
  }
  throw new BadRequestException(INVALID_PHOTO);
}
