import { useCallback, useEffect, useRef, useState } from "react";
import { AccessibilityInfo, Platform } from "react-native";
import { ERROR_MESSAGES } from "../../../constants/errorMessages";
import { NotificationApi } from "../../../services/api/notification-api";
import {
  currentSessionGeneration,
  isSameSession,
} from "../../../utils/sessionGeneration";
import { useAuthRepository } from "../../auth/context/AuthContext";
import { registerDeviceTokenForPush } from "../services/pushRegistration";

export interface TestNotificationOutcome {
  ok: boolean;
  message: string;
}

const failure = (message: string): TestNotificationOutcome => ({
  ok: false,
  message,
});

const SENT: TestNotificationOutcome = {
  ok: true,
  message:
    "Notification envoyée. Elle doit arriver dans quelques secondes, même si vous quittez l’app.",
};
const PARTLY_SENT = failure(
  "Une partie seulement de vos appareils a reçu l’envoi. Si rien n’arrive ici, fermez l’app, rouvrez-la, puis réessayez.",
);
const DENIED = failure(
  "Ce téléphone bloque les notifications de l’app. Autorisez-les dans les réglages du téléphone, puis réessayez.",
);
const NOT_REGISTERED = failure(
  "Ce téléphone n’a pas pu être enregistré pour les notifications. Réessayez dans un instant.",
);
const REFUSED = failure(
  "L’envoi vers votre téléphone a échoué. Fermez l’app, rouvrez-la, puis réessayez.",
);
const NOT_SENT = failure(
  "Le serveur n’a pas pu envoyer la notification. Réessayez plus tard.",
);

async function sendTest(
  startedIn: number,
): Promise<TestNotificationOutcome | null> {
  // The server only knows whether the push service took the message, not
  // whether this phone shows it: check the phone first.
  const registration = await registerDeviceTokenForPush();
  // The account changed meanwhile: the push would reach the next one.
  if (!isSameSession(startedIn)) return null;
  if (registration === "denied") return DENIED;
  if (registration === "failed") return NOT_REGISTERED;

  const { sent, failed, pruned } = await NotificationApi.sendTest();
  // The server does not say which device failed: it may be this one. A pruned
  // token is only an old installation.
  if (sent > 0) return failed > 0 ? PARTLY_SENT : SENT;
  return failed + pruned > 0 ? REFUSED : NOT_SENT;
}

/** Sends a push to the signed-in account's own devices and says what happened. */
export function useTestNotification() {
  const auth = useAuthRepository();
  const [available, setAvailable] = useState(false);
  const [sending, setSending] = useState(false);
  const [outcome, setOutcome] = useState<TestNotificationOutcome | null>(null);
  const inFlight = useRef(false);

  useEffect(() => {
    if (Platform.OS === "web") return;
    let active = true;
    auth
      .getAuthConfig()
      .then((config) => {
        if (!active) return;
        setAvailable(
          config.isLoggedIn &&
            !config.isGuest &&
            // The push would reach the assisted member, not the admin.
            !config.impersonating &&
            // The API simulates this account's writes: nothing would be sent.
            !config.isStoreReview,
        );
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [auth]);

  const send = useCallback(async () => {
    if (inFlight.current) return;
    inFlight.current = true;
    setSending(true);
    setOutcome(null);
    let result: TestNotificationOutcome | null;
    try {
      result = await sendTest(currentSessionGeneration());
    } catch (error) {
      result = failure(
        error instanceof Error
          ? error.message
          : ERROR_MESSAGES.OPERATION_FAILED,
      );
    }
    inFlight.current = false;
    setSending(false);
    setOutcome(result);
    // Android reads the live region by itself; VoiceOver has none.
    if (result && Platform.OS === "ios") {
      AccessibilityInfo.announceForAccessibility(result.message);
    }
  }, []);

  return { available, sending, outcome, send };
}
