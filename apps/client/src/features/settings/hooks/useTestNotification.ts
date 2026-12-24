import { useCallback, useEffect, useRef, useState } from "react";
import { ERROR_MESSAGES } from "../../../constants/errorMessages";
import { NotificationApi } from "../../../services/api/notification-api";
import { useAuthRepository } from "../../auth/context/AuthContext";
import { registerDeviceTokenForPush } from "../services/pushRegistration";

export interface TestNotificationOutcome {
  ok: boolean;
  message: string;
}

const SENT: TestNotificationOutcome = {
  ok: true,
  message:
    "Notification envoyée. Elle doit arriver dans quelques secondes, même si vous quittez l’app.",
};
const REFUSED: TestNotificationOutcome = {
  ok: false,
  message:
    "L’envoi vers votre téléphone a échoué. Fermez l’app, rouvrez-la, puis réessayez.",
};
const NO_DEVICE: TestNotificationOutcome = {
  ok: false,
  message:
    "Aucun téléphone n’a pu être joint. Autorisez les notifications de l’app dans les réglages du téléphone, puis réessayez.",
};

/** Sends a push to the signed-in account's own devices and says what happened. */
export function useTestNotification() {
  const auth = useAuthRepository();
  // Hidden until we know: during a support access the push would reach the
  // assisted member, not the admin pressing the button.
  const [available, setAvailable] = useState(false);
  const [sending, setSending] = useState(false);
  const [outcome, setOutcome] = useState<TestNotificationOutcome | null>(null);
  const inFlight = useRef(false);

  useEffect(() => {
    let active = true;
    auth
      .getAuthConfig()
      .then((config) => {
        if (active) setAvailable(config.isLoggedIn && !config.impersonating);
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
    try {
      // Asks for the permission if needed and makes sure the server knows this
      // phone, so "no device" really means the phone refuses notifications.
      await registerDeviceTokenForPush();
      const { sent, failed, pruned } = await NotificationApi.sendTest();
      if (sent > 0) setOutcome(SENT);
      else setOutcome(failed + pruned > 0 ? REFUSED : NO_DEVICE);
    } catch (error) {
      setOutcome({
        ok: false,
        message:
          error instanceof Error
            ? error.message
            : ERROR_MESSAGES.OPERATION_FAILED,
      });
    } finally {
      inFlight.current = false;
      setSending(false);
    }
  }, []);

  return { available, sending, outcome, send };
}
