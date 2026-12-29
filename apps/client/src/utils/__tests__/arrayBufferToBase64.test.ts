import { arrayBufferToBase64 } from "../arrayBufferToBase64";

const toBuffer = (s: string): ArrayBuffer => {
  const bytes = new TextEncoder().encode(s);
  return bytes.buffer.slice(0, bytes.length);
};

describe("arrayBufferToBase64", () => {
  // Oracle = Node's Buffer base64 (the encoding expo-file-system expects).
  it.each(["", "M", "Ma", "Man", "hello", "any carnal pleasure."])(
    "matches Buffer base64 for %p",
    (s) => {
      expect(arrayBufferToBase64(toBuffer(s))).toBe(
        Buffer.from(s, "utf8").toString("base64"),
      );
    },
  );

  it("handles raw binary bytes with padding", () => {
    const bytes = new Uint8Array([0, 255, 16, 128, 1, 2]);
    expect(arrayBufferToBase64(bytes.buffer)).toBe(
      Buffer.from(bytes).toString("base64"),
    );
  });

  it("returns empty string for an empty buffer", () => {
    expect(arrayBufferToBase64(new ArrayBuffer(0))).toBe("");
  });
});
