import React, { useState } from "react";
import { AppButton } from "../../../components/AppButton";

/** Rows shown first: a long career would push the next section far down. */
export const CAPPED_LIST_SIZE = 30;

interface CappedListProps<T> {
  items: T[];
  /** Plural, as written on the button: « Afficher les 42 résultats ». */
  noun: string;
  /** Must set a `key` on what it returns. */
  renderItem: (item: T) => React.ReactElement;
}

/** The latest rows, then a button that shows all of them (#1532). */
export function CappedList<T>({ items, noun, renderItem }: CappedListProps<T>) {
  const [showAll, setShowAll] = useState(false);
  const capped = !showAll && items.length > CAPPED_LIST_SIZE;
  return (
    <>
      {(capped ? items.slice(0, CAPPED_LIST_SIZE) : items).map(renderItem)}
      {capped && (
        <AppButton
          title={`Afficher les ${items.length} ${noun}`}
          variant="outline"
          onPress={() => setShowAll(true)}
          accessibilityHint="Ajoute les plus anciens à la suite de la liste"
        />
      )}
    </>
  );
}
