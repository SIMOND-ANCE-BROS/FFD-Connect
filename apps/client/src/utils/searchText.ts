const fold = (value: string) =>
  value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();

/** Case- and accent-insensitive search in any of the texts. */
export function matchesSearch(
  search: string,
  ...texts: (string | null | undefined)[]
): boolean {
  const query = fold(search);
  return !query || texts.some((text) => !!text && fold(text).includes(query));
}
