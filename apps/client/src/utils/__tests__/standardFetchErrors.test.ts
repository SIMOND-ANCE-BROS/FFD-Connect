import { installStandardFetchErrors } from "../standardFetchErrors";

const install = (impl: () => Promise<unknown>) => {
  global.fetch = jest.fn(impl) as unknown as typeof fetch;
  installStandardFetchErrors();
};
const failWith = (error: Error) => install(() => Promise.reject(error));

describe("installStandardFetchErrors (#1244)", () => {
  const realFetch = global.fetch;
  afterEach(() => {
    global.fetch = realFetch;
  });

  it("returns the answer untouched", async () => {
    const answer = { ok: true };
    install(() => Promise.resolve(answer));
    await expect(fetch("https://api.example")).resolves.toBe(answer);
  });

  it("turns an interrupted request into an AbortError", async () => {
    failWith(new Error("fetch failed: cancelled"));
    const controller = new AbortController();
    controller.abort();
    await expect(
      fetch("https://api.example", { signal: controller.signal }),
    ).rejects.toMatchObject({ name: "AbortError" });
  });

  it("turns a request without answer into a TypeError", async () => {
    failWith(new Error("fetch failed: no network"));
    const controller = new AbortController();
    await expect(
      fetch("https://api.example", { signal: controller.signal }),
    ).rejects.toThrow(TypeError);
  });

  it("leaves any other error as it is", async () => {
    const error = new Error("Unsupported FormDataPart implementation");
    failWith(error);
    await expect(fetch("https://api.example")).rejects.toBe(error);
  });
});
