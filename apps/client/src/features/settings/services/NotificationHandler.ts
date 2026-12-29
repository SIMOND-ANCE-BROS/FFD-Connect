import messaging, {
  type RemoteMessage,
} from "@react-native-firebase/messaging";
import * as Notifications from "expo-notifications";
import { Alert, Platform } from "react-native";
import { useAuthStore } from "../../../stores/auth.store";
import { planWaitingEveReminders } from "../../../utils/competitionEveReminder";
import { isDeviceOffline } from "../../../utils/connectivity";
import { createLogger } from "../../../utils/logger";
import { refreshOpenConversation } from "../../partner-search/utils/openConversation";
import { notificationTargetOf } from "./notificationTarget";

const logger = createLogger("NotificationHandler");

// RNFB warns on every call of its namespaced API. In a release those lines are
// only seen by Sentry, where they push the useful breadcrumbs out.
if (!__DEV__) {
  Object.assign(globalThis, {
    RNFB_SILENCE_MODULAR_DEPRECATION_WARNINGS: true,
  });
}

/**
 * Google Play services refuse a new registration once a device holds too many:
 * nothing the app can do. Seen on test emulators only.
 */
const isDeviceRegistrationLimit = (error: unknown): boolean =>
  error instanceof Error && error.message.includes("TOO_MANY_REGISTRATIONS");

/**
 * Oriente l'application après un tap sur une push système.
 *
 * Les deux gestionnaires étaient VIDES : l'application s'abonnait aux
 * événements et n'en faisait rien, si bien qu'un tap rouvrait l'écran courant
 * et rien d'autre. Signalé depuis l'appareil (#84).
 *
 * La destination n'est pas appliquée ici mais déposée dans le store : au moment
 * du tap, l'arbre React peut ne pas être monté (ouverture depuis l'app fermée)
 * et l'utilisateur peut ne pas encore être connecté. `AppNavigator` l'applique
 * dès que les deux conditions sont réunies.
 *
 * Une charge utile sans destination reconnue ouvre le CENTRE DE NOTIFICATIONS,
 * et non rien : l'utilisateur a tapé, il doit arriver quelque part — ne
 * serait-ce que là où la notification est lisible en entier.
 */
const openFromPush = (data: unknown): void => {
  const target = notificationTargetOf(data);
  useAuthStore
    .getState()
    .setPendingDeepLink(
      target ?? { screen: "Notifications", params: undefined },
    );
};

/** Taps on a server push, on iOS: RNFB reports the running and the closed app. */
const listenToTapsWithFirebase = (): void => {
  // Tap sur la push alors que l'application tourne en arrière-plan.
  messaging().onNotificationOpenedApp((remoteMessage) => {
    openFromPush(remoteMessage.data);
  });

  // Tap sur la push alors que l'application était fermée : le message n'est
  // lisible qu'au lancement qu'il a provoqué, d'où cette lecture unique.
  messaging()
    .getInitialNotification()
    .then((remoteMessage) => {
      if (remoteMessage) openFromPush(remoteMessage.data);
    })
    .catch(() => {});
};

const isServerPush = ({
  notification,
}: Notifications.NotificationResponse): boolean => {
  const { trigger } = notification.request;
  return trigger !== null && "type" in trigger && trigger.type === "push";
};

/**
 * Taps read through Expo. When Android has killed the app but
 * kept its task, the tapped push reaches the restored activity as a new intent,
 * usually before the JavaScript runs: React Native drops it, so RNFB has
 * nothing to report and the app opened on the home tab (#1490). Expo keeps the
 * tap until it is read, and plugins/withAndroidEarlyPushTap.js hands it the one
 * it would miss.
 *
 * On both systems the reminders planned by the phone come through here, with
 * the same `data`: RNFB ignores what Firebase did not send, so on iPhone their
 * tap opened the home tab (#1459). Expo reports the server pushes there as
 * well, which are left to RNFB: opened twice otherwise.
 */
const listenToTapsWithExpo = (): void => {
  const open = (response: Notifications.NotificationResponse): void => {
    if (Platform.OS === "ios" && isServerPush(response)) return;
    Notifications.clearLastNotificationResponse();
    openFromPush(response.notification.request.content.data);
  };
  Notifications.addNotificationResponseReceivedListener(open);
  const launchedBy = Notifications.getLastNotificationResponse();
  if (launchedBy) open(launchedBy);
};

/**
 * Body of the background handler: the single place where a message received
 * while the app is backgrounded or killed is processed. Must stay headless —
 * on Android it runs in a headless JS task with no UI, so no Alert, no
 * navigation, no store that assumes a mounted tree. Visible notifications are
 * displayed by the OS itself; only data-only payloads need work here, and none
 * is consumed yet, so this just traces the receipt (id only, never the payload,
 * which may carry personal data).
 */
export const handleBackgroundMessage = (
  remoteMessage: RemoteMessage,
): Promise<void> => {
  logger.info(
    `Background message received (id=${remoteMessage.messageId ?? "unknown"})`,
  );
  return Promise.resolve();
};

class NotificationHandler {
  async requestUserPermission() {
    // RNFB's requestPermission() asks nothing on Android and always answers
    // AUTHORIZED, while Android 13+ (API 33) hides every notification until the
    // user agrees (#1282). Whatever the answer, the phone is registered: the
    // user may still allow notifications later in the system settings.
    // Asked through Expo, never PermissionsAndroid: Android shows one request
    // at a time, and only Expo's own requests wait for each other. Sharing the
    // moment with a request from React Native lost the location one, then every
    // later one, camera included, until the next app start (#1320).
    if (Platform.OS === "android") {
      try {
        await Notifications.requestPermissionsAsync();
      } catch (error) {
        logger.warn("Could not ask for the notification permission", error);
      }
    }
    const authStatus = await messaging().requestPermission();
    const enabled =
      authStatus === messaging.AuthorizationStatus.AUTHORIZED ||
      authStatus === messaging.AuthorizationStatus.PROVISIONAL;

    if (enabled) {
      void planWaitingEveReminders();
      return await this.getToken();
    }
    return undefined;
  }

  /** Whether the system lets this app display notifications right now. */
  async isPermissionGranted(): Promise<boolean> {
    const status = await messaging().hasPermission();
    return (
      status === messaging.AuthorizationStatus.AUTHORIZED ||
      status === messaging.AuthorizationStatus.PROVISIONAL
    );
  }

  async getToken() {
    try {
      const token = await messaging().getToken();

      return token;
    } catch (error) {
      if (isDeviceRegistrationLimit(error)) {
        logger.warn("This device cannot register for notifications", error);
      } else if (await isDeviceOffline()) {
        logger.warn("No network to register for notifications", error);
      } else {
        logger.error("Failed to get FCM token:", error);
      }
      return undefined;
    }
  }

  /**
   * Registers the handler for messages received while the app is in the
   * background or killed. RNFB requires this at module scope in the entry file
   * (index.js), never inside the React lifecycle — only call it through
   * registerBackgroundMessageHandler (backgroundMessaging.ts), which also
   * guards builds without Firebase.
   */
  registerBackgroundMessageHandler(): void {
    messaging().setBackgroundMessageHandler(handleBackgroundMessage);
  }

  /**
   * Wires the foreground listeners. Called from App.tsx at startup. The
   * background handler is not part of this on purpose, see
   * registerBackgroundMessageHandler.
   */
  setupNotificationListeners() {
    // Foreground message handler
    const unsubscribe = messaging().onMessage((remoteMessage) => {
      if (refreshOpenConversation(remoteMessage.data)) return;
      if (remoteMessage.notification) {
        Alert.alert(
          remoteMessage.notification.title ?? "Notification",
          remoteMessage.notification.body ?? "",
        );
      }
    });

    if (Platform.OS !== "android") listenToTapsWithFirebase();
    if (Platform.OS !== "web") listenToTapsWithExpo();

    return unsubscribe;
  }

  /**
   * FCM rotates registration tokens (app reinstall, restore from backup, token
   * invalidation). The backend only knows the token we last sent it, so every
   * rotation has to be pushed again or the device silently stops receiving
   * notifications. Returns the unsubscribe function.
   */
  onTokenRefresh(listener: (token: string) => void): () => void {
    return messaging().onTokenRefresh(listener);
  }

  /**
   * Drops the registration token on the device itself. Used at full logout so
   * delivery stops immediately, without depending on the backend round-trip
   * succeeding. FCM mints a fresh token on the next getToken().
   */
  async deleteToken(): Promise<void> {
    await messaging().deleteToken();
  }

  async subscribeToTopic(topic: string) {
    await messaging().subscribeToTopic(topic);
  }

  async unsubscribeFromTopic(topic: string) {
    await messaging().unsubscribeFromTopic(topic);
  }
}

export const notificationHandler = new NotificationHandler();
