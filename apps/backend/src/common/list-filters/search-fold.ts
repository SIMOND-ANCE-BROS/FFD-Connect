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
 * Parity with unaccent is checked on every letter of Latin-1 and Latin
 * Extended-A against the real database
 * (test/admin-list-filters.integration-spec.ts). A rarer letter that unaccent
 * maps differently only fails to match, as before #566.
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
};

/** `value` without accents nor case, like `ffd_search_fold` in PostgreSQL. */
export function foldSearchText(value: string): string {
  return value
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .replace(/[^\u0000-\u007f]/g, (char) => UNACCENT_LETTERS[char] ?? char)
    .toLowerCase();
}
