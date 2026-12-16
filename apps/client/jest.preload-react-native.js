// Loads the react-native components that screens and modals render, once per
// rendering test file, in a synchronous `beforeAll` — so their one-time module
// cost is never billed to the first test of a file (#876; #514, #615, #862).
//
// Why: react-native exports its components through lazy getters, so a
// component's module is first required when a render reads it — inside the
// first test. Some of the preset's mocks (@react-native/jest-preset `Modal`,
// `ScrollView`) `jest.requireActual` the real component to extend it, which
// drags in Animated, VirtualizedLists, AppContainer/LogBox… Measured cold and
// under full-suite load: TouchableOpacity 12.6 s, Modal ~4.7 s, ScrollView
// ~3.6 s — past the 15 s test timeout (jest.polyfills.js) once added up, so the
// first test of the file failed while the same file passed when run alone.
//
// A synchronous hook cannot time out (jest-circus settles it before the timer
// can fire), so the cost moves out of any test's budget without bumping a
// timeout. Doing it here rather than suite by suite covers every new screen
// test without anyone having to know about it.
//
// Only files that import @testing-library/react-native render anything (every
// render goes through it, none through a wrapper): most of them load these
// components anyway, the rest pay for them in this untimed hook (~+3 s on the
// loaded client suite, cold cache). Other files (stores, services, pure logic)
// skip it — preloading there too measured +11 s on that same run.
//
// A file that mocks react-native (`jest.mock("react-native", factory)`) gets
// its mock here: the reads are then no-ops, and a name its factory leaves out
// is simply undefined.
const fs = require("fs");

const PRELOADED_COMPONENTS = [
  "ActivityIndicator",
  "Alert",
  "Animated",
  "FlatList",
  "Keyboard",
  "KeyboardAvoidingView",
  "Modal",
  "Pressable",
  "SafeAreaView",
  "ScrollView",
  "Switch",
  "Text",
  "TextInput",
  "TouchableOpacity",
  "View",
];

const { testPath } = expect.getState();
const renders = fs
  .readFileSync(testPath, "utf8")
  .includes("@testing-library/react-native");

if (renders) {
  beforeAll(() => {
    const ReactNative = require("react-native");
    for (const name of PRELOADED_COMPONENTS) {
      // Reading the export runs its lazy getter, i.e. the require.
      void ReactNative[name];
    }
  });
}

// For the guard test that every name above is a real react-native export.
module.exports = { PRELOADED_COMPONENTS };
