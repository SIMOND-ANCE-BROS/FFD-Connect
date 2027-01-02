import { NativeModule, requireOptionalNativeModule } from "expo";

declare class RestoreCredentialsModule extends NativeModule {
  /** Android 9 and later. */
  readonly isSupported: boolean;
  /** This session's key is known to the server. Never true on a new phone. */
  isRegistered(): boolean;
  markRegistered(): void;
  /** Creates this phone's key from the server's options (WebAuthn JSON). */
  create(optionsJson: string): Promise<string>;
  /** Signs a challenge with the key received; `null` without a key. */
  get(optionsJson: string): Promise<string | null>;
  /** Deletes the key. Tried again before any later use if it fails. */
  clear(): Promise<void>;
}

/**
 * Android-only native module (RestoreCredentialsModule.kt, #1557). `null` on
 * iOS, the web, jest and any binary built before it: callers do nothing.
 */
export default requireOptionalNativeModule<RestoreCredentialsModule>(
  "RestoreCredentials",
);
