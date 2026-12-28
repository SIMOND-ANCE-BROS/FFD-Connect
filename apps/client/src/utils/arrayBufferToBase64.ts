const BASE64_CHARS =
  "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

/**
 * Encode un ArrayBuffer en base64 sans passer par Blob.
 *
 * RN New Architecture (SDK 57 / RN 0.86) ne supporte PAS `new Blob([arrayBuffer])`
 * (→ "Creating blobs from 'ArrayBuffer' and 'ArrayBufferView' are not supported"),
 * donc `response.blob()` + FileReader échoue. On lit l'ArrayBuffer et on l'encode
 * nous-mêmes. Clips TTS et photos compressées sont courts → coût négligeable.
 */
export const arrayBufferToBase64 = (buffer: ArrayBuffer): string => {
  const bytes = new Uint8Array(buffer);
  let result = "";
  for (let i = 0; i < bytes.length; i += 3) {
    const b0 = bytes[i];
    const b1 = i + 1 < bytes.length ? bytes[i + 1] : 0;
    const b2 = i + 2 < bytes.length ? bytes[i + 2] : 0;
    result += BASE64_CHARS[b0 >> 2];
    result += BASE64_CHARS[((b0 & 0x03) << 4) | (b1 >> 4)];
    result +=
      i + 1 < bytes.length ? BASE64_CHARS[((b1 & 0x0f) << 2) | (b2 >> 6)] : "=";
    result += i + 2 < bytes.length ? BASE64_CHARS[b2 & 0x3f] : "=";
  }
  return result;
};
