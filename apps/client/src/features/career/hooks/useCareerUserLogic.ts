import { useCallback } from "react";
import { BackendService } from "../../../services/BackendService";
import { useCareerLoader } from "./useCareerLogic";

/** The career of another member. */
export function useCareerUserLogic(userId: string) {
  const read = useCallback(
    (authToken: string) => BackendService.getUserCareer(authToken, userId),
    [userId],
  );
  return useCareerLoader(read);
}
