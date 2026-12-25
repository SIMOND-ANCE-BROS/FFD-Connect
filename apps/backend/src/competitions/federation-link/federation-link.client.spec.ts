import { HttpService } from "@nestjs/axios";
import {
  BadRequestException,
  ServiceUnavailableException,
} from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { AxiosHeaders, AxiosRequestConfig } from "axios";
import { of } from "rxjs";
import { CircuitBreakerService } from "../../common/circuit-breaker/circuit-breaker.service";
import { FederationLinkClient } from "./federation-link.client";

const LINKED = {
  "ffd.apiBaseUrl": "https://extranet.example/api/flux",
  "ffd.apiPassword": "essai",
  "ffd.linkSecret": "x".repeat(32),
};

function clientWith(
  settings: Record<string, string>,
  answer: { status: number; data: unknown } = { status: 200, data: {} },
) {
  const request = jest.fn((_: AxiosRequestConfig) =>
    of({
      ...answer,
      statusText: "",
      headers: {},
      config: { headers: new AxiosHeaders() },
    }),
  );
  const client = new FederationLinkClient(
    { request } as unknown as HttpService,
    new ConfigService(settings),
    new CircuitBreakerService(),
  );
  return { client, request };
}

const ENTRY = { licence: "L1", event: "Adultes Latines D", wanted: true };

describe("FederationLinkClient", () => {
  it.each([
    ["no secret", { ...LINKED, "ffd.linkSecret": "" }],
    ["no password", { ...LINKED, "ffd.apiPassword": "" }],
    ["no address", { ...LINKED, "ffd.apiBaseUrl": "" }],
    [
      "the federation itself",
      { ...LINKED, "ffd.apiBaseUrl": "https://api.ffdanse.fr" },
    ],
    [
      "the federation, written differently",
      { ...LINKED, "ffd.apiBaseUrl": "https://API.FFDanse.fr./x" },
    ],
  ])("is off and sends nothing with %s", async (_, settings) => {
    const { client, request } = clientWith(settings);
    expect(client.isEnabled()).toBe(false);
    await expect(client.submitEntry("c1", ENTRY)).rejects.toThrow(
      ServiceUnavailableException,
    );
    expect(request).not.toHaveBeenCalled();
  });

  it("sends an entry to the origin of the calendar, without redirects", async () => {
    const { client, request } = clientWith(LINKED, {
      status: 200,
      data: { status: "in", bib: 0 },
    });
    await expect(client.submitEntry("a/b", ENTRY)).resolves.toEqual({
      status: "in",
      bib: 0,
    });
    expect(request.mock.calls[0][0]).toMatchObject({
      method: "POST",
      url: "https://extranet.example/api/flux/competitions/a%2Fb/inscriptions",
      maxRedirects: 0,
      data: { version: 1, ...ENTRY },
      headers: {
        Authorization: `Basic ${Buffer.from("ffd-connect:essai").toString("base64")}`,
      },
    });
  });

  it("says why an entry is refused", async () => {
    const { client } = clientWith(LINKED, {
      status: 409,
      data: { error: "Les inscriptions sont closes." },
    });
    await expect(client.submitEntry("c1", ENTRY)).rejects.toThrow(
      new BadRequestException("Les inscriptions sont closes."),
    );
  });

  it("never takes an unexpected answer for an accepted entry", async () => {
    const { client } = clientWith(LINKED, { status: 200, data: "<html>" });
    await expect(client.submitEntry("c1", ENTRY)).rejects.toThrow(
      ServiceUnavailableException,
    );
  });

  it("reads no entries nor results where there are none", async () => {
    const { client } = clientWith(LINKED, { status: 404, data: {} });
    await expect(client.entryStates("c1")).resolves.toBeNull();
    await expect(client.resultsCsv("c1")).resolves.toBeNull();
  });

  it("refuses entries of a version it does not know", async () => {
    const { client } = clientWith(LINKED, {
      status: 200,
      data: { version: 2, entries: [] },
    });
    await expect(client.entryStates("c1")).rejects.toThrow("Unreadable");
  });
});
