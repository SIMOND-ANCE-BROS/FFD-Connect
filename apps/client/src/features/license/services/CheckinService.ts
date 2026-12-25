import api from "../../../services/api";
import { Competition } from "../../competitions/context/CompetitionContext";

export interface CheckinResponse {
  user: {
    firstName: string;
    lastName: string;
  };
  registrations: {
    event: string;
    status: "SUCCESS" | "ALREADY_CHECKED_IN" | "ERROR";
    message?: string;
    bibNumber?: number;
    partner?: string;
  }[];
  /**
   * Vérification du QR signé (#168). `warning` non nul = QR accepté mais non
   * vérifié (ancien QR, signature invalide, licence expirée, numéro de
   * licence modifié depuis l'émission du QR — #466) : à montrer au staff.
   * Absent sur un backend ancien.
   */
  qrVerification?: {
    mode: "off" | "warn" | "enforce";
    status:
      | "NOT_CHECKED"
      | "VALID"
      | "UNSIGNED"
      | "INVALID_SIGNATURE"
      | "EXPIRED"
      /** QR tournant (#24) hors de sa fenêtre : capture rejouée ou horloge décalée. */
      | "STALE"
      | "LICENSE_MISMATCH";
    warning: string | null;
  };
}

export interface VolunteerTokenResponse {
  id: string;
  token: string;
  competitionId: string;
  expiresAt: string;
  name: string;
  accessUrl: string;
}

export const CheckinService = {
  checkIn: async (
    competitionId: string,
    qrData: string,
  ): Promise<CheckinResponse> => {
    const response = await api.post<CheckinResponse>(
      `/competitions/${competitionId}/checkin`,
      { qrData },
    );
    return response.data;
  },

  /** Null = no competition today. A failed request throws: it says neither. */
  getActiveCompetition: async (): Promise<Competition | null> => {
    const response = await api.get<Competition | null>("/competitions/active");
    return response.data;
  },

  generateVolunteerToken: async (
    competitionId: string,
    name?: string,
  ): Promise<VolunteerTokenResponse> => {
    const response = await api.post<VolunteerTokenResponse>(
      `/competitions/${competitionId}/volunteer/token`,
      { name },
    );
    return response.data;
  },

  checkInAsVolunteer: async (
    competitionId: string,
    token: string,
    qrData: string,
  ): Promise<CheckinResponse> => {
    const response = await api.post<CheckinResponse>(
      "/competitions/checkin/volunteer",
      { competitionId, token, qrData },
    );
    return response.data;
  },
};
