// Side-effect: configures the generated OpenAPI client (baseUrl + auth + refresh).
import "../../api/client";
import {
  competitionsControllerGetCheckInList,
  competitionsControllerGetCheckInListAsVolunteer,
} from "../../api/generated";
import {
  isCheckinList,
  type CheckinList,
} from "../../features/license/utils/checkinListStorage";

/** Entrance list of a competition for a scanner without network (#1365). */
export const CheckinListApi = {
  /** Null when there is none: offline, refused, or outside its days. */
  async get(
    competitionId: string,
    volunteerToken?: string,
  ): Promise<CheckinList | null> {
    try {
      const { data } = volunteerToken
        ? await competitionsControllerGetCheckInListAsVolunteer({
            body: { competitionId, token: volunteerToken },
          })
        : await competitionsControllerGetCheckInList({
            path: { id: competitionId },
          });
      return isCheckinList(data) ? data : null;
    } catch {
      return null;
    }
  },
};
