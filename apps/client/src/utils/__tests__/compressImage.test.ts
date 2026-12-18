import { ImageManipulator } from "expo-image-manipulator";
import type { ImagePickerAsset } from "expo-image-picker";
import {
  AVATAR_MAX_DIMENSION,
  JPEG_QUALITY,
  UPLOAD_MAX_DIMENSION,
  compressPickedImage,
} from "../compressImage";

const manipulate = ImageManipulator.manipulate as jest.Mock;

function asset(overrides: Partial<ImagePickerAsset> = {}): ImagePickerAsset {
  return {
    uri: "file:///cache/ImagePicker/photo.heic",
    width: 4032,
    height: 3024,
    fileName: "IMG_0001.HEIC",
    mimeType: "image/heic",
    fileSize: 4_500_000,
    type: "image",
    ...overrides,
  };
}

function lastContext() {
  return manipulate.mock.results.at(-1)!.value as {
    resize: jest.Mock;
    renderAsync: jest.Mock;
  };
}

describe("compressPickedImage", () => {
  beforeEach(() => manipulate.mockClear());

  it("caps the longest side of a landscape photo and re-encodes it as JPEG", async () => {
    const result = await compressPickedImage(asset());

    expect(manipulate).toHaveBeenCalledWith(
      "file:///cache/ImagePicker/photo.heic",
    );
    expect(lastContext().resize).toHaveBeenCalledWith({
      width: UPLOAD_MAX_DIMENSION,
    });
    const rendered = (await lastContext().renderAsync.mock.results[0]
      .value) as { saveAsync: jest.Mock };
    expect(rendered.saveAsync).toHaveBeenCalledWith({
      compress: JPEG_QUALITY,
      format: "jpeg",
    });
    expect(result).toMatchObject({
      uri: "file:///cache/ImagePicker/photo.heic-compressed.jpg",
      width: UPLOAD_MAX_DIMENSION,
      mimeType: "image/jpeg",
      fileName: "IMG_0001.jpg",
      fileSize: undefined,
    });
  });

  it("caps the height of a portrait photo", async () => {
    await compressPickedImage(asset({ width: 3024, height: 4032 }));

    expect(lastContext().resize).toHaveBeenCalledWith({
      height: UPLOAD_MAX_DIMENSION,
    });
  });

  it("uses the requested maximum (avatar)", async () => {
    await compressPickedImage(asset(), AVATAR_MAX_DIMENSION);

    expect(lastContext().resize).toHaveBeenCalledWith({
      width: AVATAR_MAX_DIMENSION,
    });
  });

  it("never enlarges a small photo but still re-encodes it", async () => {
    const result = await compressPickedImage(
      asset({ width: 800, height: 600, fileName: null }),
    );

    expect(lastContext().resize).not.toHaveBeenCalled();
    expect(result.mimeType).toBe("image/jpeg");
    expect(result.fileName).toBeNull();
  });

  it("returns the original photo when compression fails", async () => {
    manipulate.mockImplementationOnce(() => {
      throw new Error("native module missing");
    });
    const original = asset();

    await expect(compressPickedImage(original)).resolves.toBe(original);
  });
});
