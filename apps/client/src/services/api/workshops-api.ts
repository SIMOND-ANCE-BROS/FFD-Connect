// Side-effect: configures the generated OpenAPI client (baseUrl + auth + refresh).
import "../../api/client";
import {
  workshopsControllerFindUpcoming,
  type WorkshopDto,
} from "../../api/generated";
import { ERROR_MESSAGES } from "../../constants/errorMessages";

export type { WorkshopDto };

/** Workshops of the federal calendar (#1344). */
export const WorkshopsApi = {
  async getUpcoming(): Promise<WorkshopDto[]> {
    const { data, error } = await workshopsControllerFindUpcoming();
    if (error !== undefined || !Array.isArray(data)) {
      throw new Error(ERROR_MESSAGES.LOADING_FAILED);
    }
    return data;
  },
};
