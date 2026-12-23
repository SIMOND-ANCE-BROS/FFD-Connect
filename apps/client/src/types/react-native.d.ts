import type { HostInstance } from "react-native";

/**
 * React Native's strict TypeScript API (0.87+) no longer exports
 * `NativeMethods`, which the types of @react-native-masked-view/masked-view
 * 0.3.2 still extend: without it `MaskedView` cannot be used in JSX. Remove
 * once that package is fixed.
 */
declare module "react-native" {
  export type NativeMethods = HostInstance;
}
