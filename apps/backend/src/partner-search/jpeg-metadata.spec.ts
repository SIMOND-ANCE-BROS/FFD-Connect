import { stripJpegMetadata } from "./jpeg-metadata";

const segment = (marker: number, content: string): Buffer => {
  const body = Buffer.from(content, "latin1");
  const head = Buffer.alloc(4);
  head.writeUInt8(0xff, 0);
  head.writeUInt8(marker, 1);
  head.writeUInt16BE(body.length + 2, 2);
  return Buffer.concat([head, body]);
};
const SOI = Buffer.from([0xff, 0xd8]);
const EOI = Buffer.from([0xff, 0xd9]);
const JFIF = segment(0xe0, "JFIF\0");
const EXIF = segment(0xe1, "Exif\0\0GPS 43.6 1.44");
const ICC = segment(0xe2, "ICC_PROFILE\0");
const COMMENT = segment(0xfe, "taken at home");
const TABLE = segment(0xdb, "table");
const SCAN = Buffer.concat([
  segment(0xda, "scan"),
  Buffer.from([0x12, 0xff, 0x00, 0x34]),
]);

describe("stripJpegMetadata", () => {
  it("removes the position and the comments, and keeps the picture", () => {
    const output = stripJpegMetadata(
      Buffer.concat([SOI, JFIF, EXIF, ICC, COMMENT, TABLE, SCAN, EOI]),
    );
    expect(output).toEqual(Buffer.concat([SOI, JFIF, ICC, TABLE, SCAN, EOI]));
    expect(output.includes("GPS")).toBe(false);
  });

  it("drops what follows the end of the image", () => {
    const output = stripJpegMetadata(
      Buffer.concat([SOI, TABLE, SCAN, EOI, Buffer.from("hidden")]),
    );
    expect(output.includes("hidden")).toBe(false);
  });

  it.each([
    ["an empty file", Buffer.alloc(0)],
    ["a PNG named .jpg", Buffer.from([0x89, 0x50, 0x4e, 0x47, 0, 0])],
    ["a JPEG without an image", Buffer.concat([SOI, TABLE])],
    [
      "a segment longer than the file",
      Buffer.concat([SOI, Buffer.from([0xff, 0xdb, 0xff, 0xff, 0x00])]),
    ],
    ["a cut image", Buffer.concat([SOI, TABLE, SCAN])],
  ])("refuses %s", (_label, input) => {
    expect(() => stripJpegMetadata(input)).toThrow("Photo illisible");
  });
});
