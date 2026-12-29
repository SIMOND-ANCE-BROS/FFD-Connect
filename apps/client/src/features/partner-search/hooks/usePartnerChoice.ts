import { useState } from "react";
import type { PartnerSearchCardDto } from "../../../services/api/partner-search-api";
import { announce } from "../../../utils/announce";
import { useChoosePartner } from "./usePartnerSearch";

/** Sends a choice; `onDone` receives the conversation it opened, if any. */
export function usePartnerChoice(
  onDone: (card: PartnerSearchCardDto, matchId: string | null) => void,
) {
  const { mutateAsync, isPending } = useChoosePartner();
  const [error, setError] = useState<string | null>(null);
  const decide = (card: PartnerSearchCardDto, liked: boolean) => {
    setError(null);
    // mutateAsync, not the callbacks of mutate: of two quick choices, only
    // the last one would be answered.
    mutateAsync({ card, liked })
      .then(({ matchId }) => onDone(card, matchId))
      .catch((e: Error) => {
        setError(e.message);
        announce(e.message);
      });
  };
  return { decide, error, isPending };
}
