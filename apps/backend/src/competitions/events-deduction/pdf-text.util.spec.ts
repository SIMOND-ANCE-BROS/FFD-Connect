import { getDocumentProxy } from "unpdf";
import {
  extractPdfText,
  isPdf,
  MAX_PDF_PAGES,
  MAX_PDF_TEXT_LENGTH,
} from "./pdf-text.util";

// unpdf 2+ is ESM only, which Jest's CJS runtime cannot load (the Jest
// configs map it to test/mocks/unpdf.mock.ts): the library is mocked here.
// Real extraction was exercised outside Jest (plain Node, real FFD circulars;
// unpdf 1.9.1 -> 2.2.3 compared on generated PDFs, same text; 3.1.0 checked
// the same way through the compiled backend).
jest.mock("unpdf", () => ({ getDocumentProxy: jest.fn() }));

const mockedGetDocumentProxy = getDocumentProxy as jest.MockedFunction<
  typeof getDocumentProxy
>;

type Item = { str?: string; hasEOL?: boolean };

function fakePdf(pages: Item[][]) {
  const destroy = jest.fn().mockResolvedValue(undefined);
  const getPage = jest.fn((pageNumber: number) =>
    Promise.resolve({
      getTextContent: () => Promise.resolve({ items: pages[pageNumber - 1] }),
    }),
  );
  const pdf = {
    numPages: pages.length,
    getPage,
    loadingTask: { destroy },
  } as unknown as Awaited<ReturnType<typeof getDocumentProxy>>;
  mockedGetDocumentProxy.mockResolvedValue(pdf);
  return { destroy, getPage };
}

describe("isPdf", () => {
  it("recognises the %PDF magic bytes", () => {
    expect(isPdf(Buffer.from("%PDF-1.7\n"))).toBe(true);
    expect(isPdf(Buffer.from("<html>"))).toBe(false);
    expect(isPdf(Buffer.from("%P"))).toBe(false);
  });
});

describe("extractPdfText", () => {
  beforeEach(() => jest.clearAllMocks());

  it("joins text items, keeps line breaks and releases the document", async () => {
    const { destroy } = fakePdf([
      [
        { str: "Juniors 1", hasEOL: false },
        { str: " Latines", hasEOL: true },
      ],
      [{ str: "Youth" }, {}],
    ]);
    const data = new Uint8Array([0x25, 0x50, 0x44, 0x46]);

    await expect(extractPdfText(data)).resolves.toBe(
      "Juniors 1 Latines\n\nYouth\n",
    );
    expect(mockedGetDocumentProxy).toHaveBeenCalledWith(data, {
      verbosity: 0,
    });
    expect(destroy).toHaveBeenCalledTimes(1);
  });

  it(`reads at most ${MAX_PDF_PAGES} pages`, async () => {
    const { getPage } = fakePdf(
      Array.from({ length: MAX_PDF_PAGES + 30 }, () => [{ str: "x" }]),
    );

    await extractPdfText(new Uint8Array([1]));

    expect(getPage).toHaveBeenCalledTimes(MAX_PDF_PAGES);
  });

  it(`stops at ${MAX_PDF_TEXT_LENGTH} characters`, async () => {
    const { getPage } = fakePdf(
      Array.from({ length: 5 }, () => [
        { str: "a".repeat(MAX_PDF_TEXT_LENGTH) },
      ]),
    );

    const text = await extractPdfText(new Uint8Array([1]));

    expect(text).toHaveLength(MAX_PDF_TEXT_LENGTH);
    expect(getPage).toHaveBeenCalledTimes(1);
  });

  it("stops reading items within a page once the cap is reached", async () => {
    let itemsRead = 0;
    const items = Array.from({ length: 1_000 }, () => ({
      get str() {
        itemsRead++;
        return "b".repeat(1_000);
      },
      hasEOL: false,
    }));
    fakePdf([items, [{ str: "never read" }]]);

    const text = await extractPdfText(new Uint8Array([1]));

    expect(text).toHaveLength(MAX_PDF_TEXT_LENGTH);
    // 50 items of 1k chars reach the cap; the 950 others are never touched.
    expect(itemsRead).toBeLessThanOrEqual(2 * (MAX_PDF_TEXT_LENGTH / 1_000));
    expect(text).not.toContain("never read");
  });

  it("releases the document when extraction fails", async () => {
    const { destroy, getPage } = fakePdf([[{ str: "x" }]]);
    getPage.mockRejectedValueOnce(new Error("bad xref"));

    await expect(extractPdfText(new Uint8Array([1]))).rejects.toThrow(
      "bad xref",
    );
    expect(destroy).toHaveBeenCalledTimes(1);
  });
});
