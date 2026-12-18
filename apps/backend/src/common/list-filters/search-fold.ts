/**
 * Accent- and case-insensitive text search of the back-office (#566).
 *
 * PostgreSQL keeps folded copies of the searchable text columns
 * (`firstNameSearch`, `titleSearch`…): generated columns of
 * `ffd_search_fold(col)` = `lower(unaccent(col))`, see migration
 * 20261218120000_admin_accent_insensitive_search. A search value is folded
 * here the same way and matched against those columns, so « Zoe » finds
 * « Zoé » and « eloise » finds « Éloïse ». Queries stay plain Prisma filters:
 * no raw SQL.
 *
 * Parity with unaccent is checked against the real database on every letter
 * of Latin-1 and Latin Extended-A plus Greek, Cyrillic, kana and hangul
 * samples (test/admin-list-filters.integration-spec.ts).
 */

/** Letters unaccent rewrites that have no Unicode decomposition. */
const UNACCENT_LETTERS: Readonly<Record<string, string>> = {
  Æ: "AE",
  æ: "ae",
  Ð: "D",
  ð: "d",
  Ø: "O",
  ø: "o",
  Þ: "TH",
  þ: "th",
  ß: "ss",
  Đ: "D",
  đ: "d",
  Ħ: "H",
  ħ: "h",
  ı: "i",
  Ĳ: "IJ",
  ĳ: "ij",
  ĸ: "q",
  Ŀ: "L",
  ŀ: "l",
  Ł: "L",
  ł: "l",
  ŉ: "'n",
  Ŋ: "N",
  ŋ: "n",
  Œ: "OE",
  œ: "oe",
  Ŧ: "T",
  ŧ: "t",
  ſ: "s",
  ẞ: "SS",
  // Cyrillic: unaccent only rewrites ё.
  Ё: "Е",
  ё: "е",
};

/**
 * `value` without accents nor case, like `ffd_search_fold` in PostgreSQL.
 * unaccent only strips the marks of Latin and Greek letters: a Cyrillic,
 * kana or hangul letter keeps its marks (« й », « が », « 한 ») and is put
 * back together (NFC), so an exact search for it still matches. The final
 * sigma ς is written σ, like ffd_search_fold does.
 */
export function foldSearchText(value: string): string {
  return (
    value
      .normalize("NFD")
      .replace(/([\p{Script=Latin}\p{Script=Greek}])\p{M}+/gu, "$1")
      .normalize("NFC")
      .replace(/[^\u0000-\u007f]/g, (char) => UNACCENT_LETTERS[char] ?? char)
      .toLowerCase()
      // JavaScript lower-cases a word-final Σ to ς, PostgreSQL to σ: both sides
      // use σ (ffd_search_fold translates ς too).
      .replace(/ς/g, "σ")
  );
}
