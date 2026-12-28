import { createServer, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { HttpService } from "@nestjs/axios";
import { ConfigService } from "@nestjs/config";
import axios from "axios";
import { of } from "rxjs";
import {
  FfdDocumentTooLargeError,
  MAX_FFD_DOCUMENT_BYTES,
} from "./competition-events-deduction.service";
import { FfdApiClient } from "./ffd-api.client";

/**
 * The cap, plus what the two socket buffers can hold (recent Linux
 * kernels let them grow to 36 MB together): far from the 500 MB announced or an
 * endless body.
 */
const ABORTED_BELOW_BYTES = 5 * MAX_FFD_DOCUMENT_BYTES;

/**
 * Real axios against a local HTTP server: proves the document size cap is
 * enforced WHILE streaming (the transfer is aborted), not by measuring a
 * fully downloaded buffer.
 */
describe("FfdApiClient.downloadDocument (real HTTP)", () => {
  let server: Server;
  let baseUrl: string;
  let bytesSent = 0;
  let handler: (res: ServerResponse) => void;

  beforeAll(async () => {
    server = createServer((_req, res) => handler(res));
    await new Promise<void>((resolve) =>
      server.listen(0, "127.0.0.1", resolve),
    );
    baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });

  afterAll(async () => {
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });

  beforeEach(() => {
    bytesSent = 0;
  });

  /**
   * Sends until the client hangs up, one chunk at a time as the socket drains:
   * writing on a timer also counted what still waited in this process, without
   * any bound on a busy machine.
   */
  const sendForever = (res: ServerResponse, chunk: Buffer) => {
    const send = () => {
      while (!res.destroyed) {
        bytesSent += chunk.length;
        if (!res.write(chunk)) {
          res.once("drain", send);
          return;
        }
      }
    };
    send();
  };

  const makeService = () =>
    new FfdApiClient(new HttpService(axios.create()), {
      get: () => baseUrl,
    } as unknown as ConfigService);

  it("aborts an endless chunked transfer once the cap is crossed", async () => {
    const chunk = Buffer.alloc(256 * 1024, 0x41);
    handler = (res) => {
      res.writeHead(200, { "content-type": "application/pdf" });
      res.write("%PDF-");
      sendForever(res, chunk);
    };

    await expect(
      makeService().downloadDocument(`${baseUrl}/endless.pdf`),
    ).rejects.toBeInstanceOf(FfdDocumentTooLargeError);

    expect(bytesSent).toBeLessThan(ABORTED_BELOW_BYTES);
  });

  it("aborts a transfer whose Content-Length lies about a huge body", async () => {
    const chunk = Buffer.alloc(256 * 1024, 0x42);
    handler = (res) => {
      res.writeHead(200, {
        "content-type": "application/pdf",
        "content-length": String(MAX_FFD_DOCUMENT_BYTES * 50),
      });
      sendForever(res, chunk);
    };

    await expect(
      makeService().downloadDocument(`${baseUrl}/announced.pdf`),
    ).rejects.toBeInstanceOf(FfdDocumentTooLargeError);
    expect(bytesSent).toBeLessThan(ABORTED_BELOW_BYTES);
  });

  it("returns a document under the cap", async () => {
    handler = (res) => {
      res.writeHead(200, { "content-type": "application/pdf" });
      res.end("%PDF-1.7 small");
    };

    const data = await makeService().downloadDocument(`${baseUrl}/ok.pdf`);

    expect(data.toString()).toBe("%PDF-1.7 small");
  });
});

describe("FfdApiClient.list", () => {
  it.each([
    ["Compétitions", "Compétitions"],
    [null, null],
  ])("asks for the category %s", async (category, asked) => {
    const get = jest.fn((_url: string) =>
      of({ status: 200, headers: {}, data: { "hydra:member": [] } }),
    );
    const client = new FfdApiClient(
      { get } as unknown as HttpService,
      {
        get: (key: string) =>
          key === "ffd.apiBaseUrl" ? "https://calendar.example" : undefined,
      } as unknown as ConfigService,
    );
    await expect(client.list(category, 4)).resolves.toEqual({
      items: [],
      complete: true,
    });
    const { searchParams } = new URL(get.mock.calls[0][0]);
    expect(searchParams.get("type.eventCategories.title")).toBe(asked);
  });
});
