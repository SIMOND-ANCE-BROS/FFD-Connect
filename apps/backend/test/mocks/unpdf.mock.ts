/**
 * Jest stand-in for `unpdf` (moduleNameMapper in the backend Jest configs).
 *
 * unpdf 2.x is ESM only (`import.meta`): Jest's CommonJS runtime cannot even
 * parse it, so every suite that imports the competitions module, directly or
 * through AppModule, failed to load. The Node runtime is unaffected: it loads
 * the ESM build with `require(esm)`. Real extraction never worked under Jest
 * (unpdf 1.x loaded pdf.js with a dynamic import): suites that need a result
 * mock `unpdf` or `extractPdfText` themselves.
 */
export function getDocumentProxy(): Promise<never> {
  return Promise.reject(
    new Error("unpdf is not loadable under Jest: mock it in the suite"),
  );
}
