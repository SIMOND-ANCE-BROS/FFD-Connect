import { NativeStackNavigationProp } from "@react-navigation/native-stack";
import { render, fireEvent } from "@testing-library/react-native";
import { RootStackParamList } from "../navigation/types";

/**
 * Creates a typed mock of the React Navigation 'navigation' object.
 */
export function createMockNavigation(): NativeStackNavigationProp<RootStackParamList> {
  const navigation = {
    navigate: jest.fn(),
    replace: jest.fn(),
    push: jest.fn(),
    pop: jest.fn(),
    popToTop: jest.fn(),
    popTo: jest.fn(),
    goBack: jest.fn(),
    dispatch: jest.fn(),
    setOptions: jest.fn(),
    addListener: jest.fn().mockReturnValue(jest.fn()),
    removeListener: jest.fn(),
    isFocused: jest.fn().mockReturnValue(true),
    canGoBack: jest.fn().mockReturnValue(true),
    getParent: jest.fn(),
    getState: jest.fn(),
    setParams: jest.fn(),
    emit: jest.fn().mockReturnValue({ defaultPrevented: false }),
    reset: jest.fn(),
  };

  return navigation as unknown as NativeStackNavigationProp<RootStackParamList>;
}

/**
 * Creates a typed mock of the React Navigation 'route' object.
 */
export function createMockRoute<T extends keyof RootStackParamList>(
  name: T,
  params: RootStackParamList[T],
) {
  return {
    key: `${name}-key`,
    name: name,
    params: params,
  };
}

/**
 * Creates typed props for a NativeStackScreen component.
 */
export function createMockScreenProps<T extends keyof RootStackParamList>(
  name: T,
  params: RootStackParamList[T],
) {
  return {
    navigation: createMockNavigation(),
    route: createMockRoute(name, params),
  };
}

// Re-export testing library utilities
export { render, fireEvent };
