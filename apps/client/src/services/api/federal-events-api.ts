// Side-effect: configures the generated OpenAPI client (baseUrl + auth + refresh).
import "../../api/client";
import {
  federalEventsControllerFindUpcoming,
  type FederalEventDto,
} from "../../api/generated";
import { ERROR_MESSAGES } from "../../constants/errorMessages";

export type { FederalEventDto };

/** Events of the federal calendar, competitions aside (#1443). */
export const FederalEventsApi = {
  async getUpcoming(): Promise<FederalEventDto[]> {
    const { data, error } = await federalEventsControllerFindUpcoming();
    if (error !== undefined || !Array.isArray(data)) {
      throw new Error(ERROR_MESSAGES.LOADING_FAILED);
    }
    return data;
  },
};
