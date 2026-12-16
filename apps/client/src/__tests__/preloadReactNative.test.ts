import * as ReactNative from "react-native";

// The global preload (jest.preload-react-native.js, #876) reads these exports
// silently, so a typo or a component dropped by a react-native upgrade would
// quietly stop preloading it — and the first-test timeouts would come back
// under load. This file renders nothing, so the preload hook itself skips it.
const { PRELOADED_COMPONENTS } = jest.requireActual<{
  PRELOADED_COMPONENTS: string[];
}>("../../jest.preload-react-native");

describe("global react-native preload (#876)", () => {
  it.each(PRELOADED_COMPONENTS)("%s is a react-native export", (name) => {
    expect((ReactNative as Record<string, unknown>)[name]).toBeDefined();
  });
});
