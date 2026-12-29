import { BACKEND_URL } from "../../config";
import { ERROR_MESSAGES } from "../../constants/errorMessages";
import {
  notificationsControllerDeleteAllMyNotifications,
  notificationsControllerDeleteMyNotification,
  notificationsControllerGetMyPreferences,
  notificationsControllerSendTestNotification,
  notificationsControllerUpdateMyPreference,
  type UpdateNotificationPreferenceDto,
} from "../../api/generated";
import { failureOf, runWithBody, type GeneratedResult } from "./generated-call";
import { httpGet, httpPost, httpRequest } from "../../utils/httpInterceptor";

/**
 * Une entrée du catalogue de notifications, telle que le serveur la décrit.
 *
 * `type` est volontairement typé `string` et NON par l'union littérale du SDK
 * généré : le client ne fait jamais de branchement dessus, et un type ajouté
 * côté backend doit continuer de s'afficher sans régénérer ni livrer de client.
 * Libellé et description viennent du serveur pour la même raison.
 */
export interface NotificationPreference {
  type: string;
  label: string;
  description: string;
  enabled: boolean;
}

/** What the server answers to a test notification: one count per outcome. */
interface TestNotificationResult {
  sent: number;
  failed: number;
  pruned: number;
}

export const NotificationApi = {
  /** Sends a test push to the devices of the caller, and to nobody else. */
  async sendTest(): Promise<TestNotificationResult> {
    // The contract only documents an example, so the body is `unknown`.
    return runWithBody(
      () =>
        notificationsControllerSendTestNotification() as Promise<
          GeneratedResult<TestNotificationResult>
        >,
    );
  },

  async getNotifications<T = unknown>(token: string): Promise<T> {
    return httpGet(`${BACKEND_URL}/notifications`, {
      headers: { Authorization: `Bearer ${token}` },
      errorMessage: ERROR_MESSAGES.LOADING_FAILED,
      logErrors: true,
    });
  },

  async markNotificationAsRead(token: string, id: string) {
    return httpRequest(`${BACKEND_URL}/notifications/${id}/read`, {
      method: "PATCH",
      headers: { Authorization: `Bearer ${token}` },
      errorMessage: ERROR_MESSAGES.OPERATION_FAILED,
      logErrors: true,
    });
  },

  async getPreferences(): Promise<NotificationPreference[]> {
    const { data, error, response } =
      await notificationsControllerGetMyPreferences();
    if (error || !data) {
      throw failureOf({ error, response }, ERROR_MESSAGES.LOADING_FAILED);
    }
    return data;
  },

  async updatePreference(
    type: string,
    enabled: boolean,
  ): Promise<NotificationPreference> {
    const { data, error, response } =
      await notificationsControllerUpdateMyPreference({
        // Le serveur publie une union littérale ; le client la traite comme une
        // clé opaque, d'où la conversion au seul point de contact.
        body: {
          type: type as UpdateNotificationPreferenceDto["type"],
          enabled,
        },
      });
    if (error || !data) {
      throw failureOf({ error, response }, ERROR_MESSAGES.OPERATION_FAILED);
    }
    return data;
  },

  /**
   * Supprime une notification du feed.
   *
   * Passe par le client généré, et non par un `httpRequest` manuel comme les
   * appels historiques voisins : le contrat vient alors de swagger.json, et une
   * route renommée casse à la compilation plutôt qu'à l'exécution.
   */
  async deleteNotification(id: string): Promise<void> {
    const { error, response } =
      await notificationsControllerDeleteMyNotification({
        path: { id },
      });
    if (error) {
      throw failureOf({ error, response }, ERROR_MESSAGES.OPERATION_FAILED);
    }
  },

  /** Vide le feed. Renvoie le nombre de notifications réellement supprimées. */
  async deleteAllNotifications(): Promise<number> {
    const { data, error, response } =
      await notificationsControllerDeleteAllMyNotifications();
    if (error) {
      throw failureOf({ error, response }, ERROR_MESSAGES.OPERATION_FAILED);
    }
    return data.count;
  },

  async markAllNotificationsAsRead(token: string) {
    return httpPost(
      `${BACKEND_URL}/notifications/read-all`,
      {},
      {
        headers: { Authorization: `Bearer ${token}` },
        errorMessage: ERROR_MESSAGES.OPERATION_FAILED,
        logErrors: true,
      },
    );
  },
};
