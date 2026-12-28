import * as Sentry from "@sentry/react-native";
import * as Notifications from "expo-notifications";
import {
  Alert,
  AppState,
  type AppStateStatus,
  PermissionsAndroid,
  Platform,
} from "react-native";
import type { MockNotificationMessage } from "../../../../__tests__/mocks/types";
import { registerOpenConversation } from "../../../partner-search/utils/openConversation";
import {
  handleBackgroundMessage,
  notificationHandler,
} from "../NotificationHandler";

let onMessageHandler: ((message: MockNotificationMessage) => void) | null =
  null;
let mockOnOpenedHandler: ((message: MockNotificationMessage) => void) | null =
  null;
let mockInitialNotification: Promise<MockNotificationMessage | null> =
  Promise.resolve(null);

let mockMessaging: jest.Mock;

const mockSetPendingDeepLink = jest.fn();
jest.mock("../../../../stores/auth.store", () => ({
  useAuthStore: {
    getState: () => ({ setPendingDeepLink: mockSetPendingDeepLink }),
  },
}));

jest.mock("@react-native-firebase/messaging", () => {
  mockMessaging = jest.fn(() => ({
    requestPermission: jest.fn(),
    getToken: jest.fn(),
    setBackgroundMessageHandler: jest.fn(),
    onMessage: jest.fn(
      (handler: (message: MockNotificationMessage) => void) => {
        onMessageHandler = handler;
        return jest.fn();
      },
    ),
    onNotificationOpenedApp: jest.fn(
      (handler: (message: MockNotificationMessage) => void) => {
        mockOnOpenedHandler = handler;
        return jest.fn();
      },
    ),
    getInitialNotification: jest.fn(() => mockInitialNotification),
    subscribeToTopic: jest.fn(),
    unsubscribeFromTopic: jest.fn(),
  }));

  mockMessaging.AuthorizationStatus = {
    AUTHORIZED: 1,
    PROVISIONAL: 2,
  };

  return {
    __esModule: true,
    default: mockMessaging,
    AuthorizationStatus: mockMessaging.AuthorizationStatus,
  };
});

describe("NotificationHandler", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    onMessageHandler = null;
  });

  it("refreshes the open conversation instead of showing an alert (#8)", () => {
    const alert = jest.spyOn(Alert, "alert").mockImplementation(() => {});
    const refresh = jest.fn();
    const close = registerOpenConversation("m1", refresh);
    notificationHandler.setupNotificationListeners();
    const push = (matchId: string) =>
      onMessageHandler?.({
        notification: { title: "Camille", body: "Nouveau message" },
        data: { type: "PARTNER_SEARCH", matchId },
      });

    push("m1");
    expect(refresh).toHaveBeenCalledTimes(1);
    expect(alert).not.toHaveBeenCalled();
    push("m2");
    expect(alert).toHaveBeenCalledTimes(1);
    close();
    alert.mockRestore();
  });

  /**
   * Les deux gestionnaires étaient VIDES (#84) : l'application s'abonnait aux
   * événements et n'en faisait rien, si bien qu'un tap sur la push rouvrait
   * l'écran courant et rien d'autre.
   */
  describe("tap sur une push système", () => {
    it("dépose la compétition visée, app en arrière-plan", () => {
      notificationHandler.setupNotificationListeners();

      mockOnOpenedHandler?.({ data: { competitionId: "comp-42" } });

      expect(mockSetPendingDeepLink).toHaveBeenCalledWith({
        screen: "CompetitionDetail",
        params: { competitionId: "comp-42" },
      });
    });

    it("dépose la compétition visée, app lancée depuis l'état fermé", async () => {
      mockInitialNotification = Promise.resolve({
        data: { competitionId: "comp-7" },
      } as MockNotificationMessage);

      notificationHandler.setupNotificationListeners();
      await mockInitialNotification;
      await Promise.resolve();

      expect(mockSetPendingDeepLink).toHaveBeenCalledWith({
        screen: "CompetitionDetail",
        params: { competitionId: "comp-7" },
      });
    });

    it("opens the licence renewal screen from a renewal decision push (#269)", () => {
      notificationHandler.setupNotificationListeners();

      mockOnOpenedHandler?.({
        data: {
          type: "LICENSE_RENEWAL_DECISION",
          requestId: "req-1",
          status: "APPROVED",
        },
      });

      expect(mockSetPendingDeepLink).toHaveBeenCalledWith({
        screen: "LicenseRenewal",
        params: undefined,
      });
    });

    it("opens the licence renewal screen when the decision push launched the app (#269)", async () => {
      mockInitialNotification = Promise.resolve({
        data: {
          type: "LICENSE_RENEWAL_DECISION",
          requestId: "req-1",
          status: "REJECTED",
        },
      } as MockNotificationMessage);

      notificationHandler.setupNotificationListeners();
      await mockInitialNotification;
      await Promise.resolve();

      expect(mockSetPendingDeepLink).toHaveBeenCalledWith({
        screen: "LicenseRenewal",
        params: undefined,
      });
    });

    // L'utilisateur a tapé : il doit arriver quelque part, ne serait-ce que là
    // où la notification est lisible en entier.
    it("ouvre le centre de notifications quand la charge utile ne désigne rien", () => {
      notificationHandler.setupNotificationListeners();

      mockOnOpenedHandler?.({ data: { type: "test" } });

      expect(mockSetPendingDeepLink).toHaveBeenCalledWith({
        screen: "Notifications",
        params: undefined,
      });
    });

    it("ne dépose rien si l'application n'a pas été lancée par une push", async () => {
      mockInitialNotification = Promise.resolve(null);

      notificationHandler.setupNotificationListeners();
      await mockInitialNotification;
      await Promise.resolve();

      expect(mockSetPendingDeepLink).not.toHaveBeenCalled();
    });
  });

  it("requests permission and returns token when enabled", async () => {
    const instance = mockMessaging();
    mockMessaging.mockReturnValue(instance);
    instance.requestPermission.mockResolvedValue(
      mockMessaging.AuthorizationStatus.AUTHORIZED,
    );
    instance.getToken.mockResolvedValue("token");

    const token = await notificationHandler.requestUserPermission();

    expect(token).toBe("token");
  });

  it("shows alert on foreground notification", async () => {
    jest.spyOn(Alert, "alert").mockImplementation(() => {});
    const instance = mockMessaging();
    mockMessaging.mockReturnValue(instance);
    notificationHandler.setupNotificationListeners();

    expect(onMessageHandler).toBeDefined();
    onMessageHandler?.({
      notification: { title: "Hello", body: "World" },
    });

    expect(Alert.alert).toHaveBeenCalledWith("Hello", "World");
  });

  it("wires the foreground listeners without the background handler (#775)", () => {
    const instance = mockMessaging();
    mockMessaging.mockReturnValue(instance);

    notificationHandler.setupNotificationListeners();

    expect(instance.onMessage).toHaveBeenCalledTimes(1);
    expect(instance.getInitialNotification).toHaveBeenCalledTimes(1);
    expect(instance.onNotificationOpenedApp).toHaveBeenCalledTimes(1);
    // Registered at module scope from index.js instead, never from App.tsx.
    expect(instance.setBackgroundMessageHandler).not.toHaveBeenCalled();
  });

  // A push received while the app is closed starts its JavaScript without a
  // screen: RNFB cannot read the tapped notification yet (#1490).
  it("on Android, waits for the app to be on screen to read the tapped push", async () => {
    const os = jest.replaceProperty(Platform, "OS", "android");
    // React Native's Jest mock makes it a function, replaceProperty refuses it.
    const { currentState } = AppState;
    Object.assign(AppState, { currentState: "background" });
    let onChange: (next: AppStateStatus) => void = () => undefined;
    const remove = jest.fn();
    const listen = jest
      .spyOn(AppState, "addEventListener")
      .mockImplementation((_event, handler) => {
        onChange = handler;
        return { remove };
      });
    const instance = mockMessaging();
    mockMessaging.mockReturnValue(instance);

    notificationHandler.setupNotificationListeners();
    onChange("inactive");
    expect(instance.getInitialNotification).not.toHaveBeenCalled();

    onChange("active");
    expect(instance.getInitialNotification).toHaveBeenCalledTimes(1);
    expect(remove).toHaveBeenCalledTimes(1);
    listen.mockRestore();
    Object.assign(AppState, { currentState });
    os.restore();
  });

  it("registers the shared background handler body", () => {
    const instance = mockMessaging();
    mockMessaging.mockReturnValue(instance);

    notificationHandler.registerBackgroundMessageHandler();

    expect(instance.setBackgroundMessageHandler).toHaveBeenCalledWith(
      handleBackgroundMessage,
    );
  });

  it("handles a data-only background message without throwing", async () => {
    await expect(
      handleBackgroundMessage({
        messageId: "m-1",
        data: { kind: "sync" },
        fcmOptions: {},
      }),
    ).resolves.toBeUndefined();
    await expect(
      handleBackgroundMessage({ data: {}, fcmOptions: {} }),
    ).resolves.toBeUndefined();
  });

  it("requestUserPermission returns token when PROVISIONAL", async () => {
    const instance = mockMessaging();
    mockMessaging.mockReturnValue(instance);
    instance.requestPermission.mockResolvedValue(
      mockMessaging.AuthorizationStatus.PROVISIONAL,
    );
    instance.getToken.mockResolvedValue("provisional-token");

    const token = await notificationHandler.requestUserPermission();

    expect(token).toBe("provisional-token");
  });

  it("requestUserPermission returns undefined when not enabled", async () => {
    const instance = mockMessaging();
    mockMessaging.mockReturnValue(instance);
    instance.requestPermission.mockResolvedValue(0); // denied

    const token = await notificationHandler.requestUserPermission();

    expect(token).toBeUndefined();
  });

  it("getToken returns undefined on error", async () => {
    const instance = mockMessaging();
    mockMessaging.mockReturnValue(instance);
    instance.requestPermission.mockResolvedValue(
      mockMessaging.AuthorizationStatus.AUTHORIZED,
    );
    instance.getToken.mockRejectedValue(new Error("FCM unavailable"));

    const token = await notificationHandler.requestUserPermission();

    expect(token).toBeUndefined();
  });

  it.each([
    ["java.io.IOException: TOO_MANY_REGISTRATIONS", 0],
    ["java.io.IOException: AUTHENTICATION_FAILED", 1],
  ])("getToken failing with %s creates %i error event", async (msg, events) => {
    const capture = jest.spyOn(Sentry, "captureException");
    const breadcrumb = jest.spyOn(Sentry, "addBreadcrumb");
    const instance = mockMessaging();
    mockMessaging.mockReturnValue(instance);
    instance.getToken.mockRejectedValue(new Error(msg));

    await expect(notificationHandler.getToken()).resolves.toBeUndefined();

    expect(capture).toHaveBeenCalledTimes(events);
    // Never swallowed: the device limit leaves a breadcrumb.
    expect(breadcrumb).toHaveBeenCalledTimes(1 - events);
  });

  it.each([
    [false, true],
    [true, undefined],
  ])("with __DEV__ %s, silences RNFB warnings: %s", (dev, silenced) => {
    const scope = globalThis as unknown as Record<string, unknown>;
    const originalDev = scope.__DEV__;
    delete scope.RNFB_SILENCE_MODULAR_DEPRECATION_WARNINGS;
    scope.__DEV__ = dev;
    try {
      jest.isolateModules(() => {
        jest.requireActual("../NotificationHandler");
      });
      expect(scope.RNFB_SILENCE_MODULAR_DEPRECATION_WARNINGS).toBe(silenced);
    } finally {
      scope.__DEV__ = originalDev;
      delete scope.RNFB_SILENCE_MODULAR_DEPRECATION_WARNINGS;
    }
  });

  it("subscribeToTopic delegates to messaging", async () => {
    const instance = mockMessaging();
    mockMessaging.mockReturnValue(instance);
    instance.subscribeToTopic.mockResolvedValue(undefined);

    await notificationHandler.subscribeToTopic("competition-123");

    expect(instance.subscribeToTopic).toHaveBeenCalledWith("competition-123");
  });

  it("unsubscribeFromTopic delegates to messaging", async () => {
    const instance = mockMessaging();
    mockMessaging.mockReturnValue(instance);
    instance.unsubscribeFromTopic.mockResolvedValue(undefined);

    await notificationHandler.unsubscribeFromTopic("competition-123");

    expect(instance.unsubscribeFromTopic).toHaveBeenCalledWith(
      "competition-123",
    );
  });

  describe("Android notification permission (#1282)", () => {
    const originalOS = Platform.OS;
    const setOS = (OS: string) =>
      Object.defineProperty(Platform, "OS", { value: OS, configurable: true });
    const request = Notifications.requestPermissionsAsync as jest.Mock;

    beforeEach(() => {
      request.mockReset().mockResolvedValue({ status: "denied" });
      const instance = mockMessaging();
      mockMessaging.mockReturnValue(instance);
      instance.requestPermission.mockResolvedValue(
        mockMessaging.AuthorizationStatus.AUTHORIZED,
      );
      instance.getToken.mockResolvedValue("android-token");
    });

    afterEach(() => {
      setOS(originalOS);
    });

    it("asks on Android, and registers the phone whatever the answer", async () => {
      setOS("android");

      await expect(notificationHandler.requestUserPermission()).resolves.toBe(
        "android-token",
      );
      expect(request).toHaveBeenCalledTimes(1);
    });

    // A request made outside Expo's queue makes the location and camera ones
    // disappear until the next app start.
    it("never asks through React Native (#1320)", async () => {
      setOS("android");
      const reactNativeRequest = jest.spyOn(PermissionsAndroid, "request");

      await notificationHandler.requestUserPermission();

      expect(reactNativeRequest).not.toHaveBeenCalled();
      reactNativeRequest.mockRestore();
    });

    it("still registers the phone when asking fails", async () => {
      setOS("android");
      request.mockRejectedValue(new Error("no activity"));

      await expect(notificationHandler.requestUserPermission()).resolves.toBe(
        "android-token",
      );
    });

    it("leaves the question to Firebase on iOS", async () => {
      setOS("ios");

      await notificationHandler.requestUserPermission();

      expect(request).not.toHaveBeenCalled();
    });
  });

  it.each([
    [1, true],
    [2, true],
    [0, false],
  ])("reads permission status %s as %s", async (status, granted) => {
    const instance = mockMessaging();
    mockMessaging.mockReturnValue(instance);
    instance.hasPermission = jest.fn().mockResolvedValue(status);

    await expect(notificationHandler.isPermissionGranted()).resolves.toBe(
      granted,
    );
  });
});
