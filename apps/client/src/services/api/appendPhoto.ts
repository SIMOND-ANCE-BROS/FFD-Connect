import { File } from "expo-file-system";
import { Platform } from "react-native";

/** `append` as the platform has it: a file part may be a Blob. */
type FilePartForm = {
  append(name: string, value: unknown, fileName?: string): void;
};

/**
 * Adds a picked photo to a form as a file part (#1244). Expo's `fetch` (SDK 58)
 * refuses React Native's `{ uri, type, name }`: it reads the bytes of a `File`.
 * On the web the picker returns a `blob:` or `data:` address, read by `fetch`.
 */
export async function appendPhoto(
  form: FormData,
  field: string,
  uri: string,
  webFileName: string,
): Promise<void> {
  const target = form as unknown as FilePartForm;
  if (Platform.OS === "web") {
    const photo = await (await fetch(uri)).blob();
    target.append(field, photo, webFileName);
    return;
  }
  target.append(field, new File(uri));
}
