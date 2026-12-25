import { getQueueToken } from "@nestjs/bullmq";
import { INestApplication, ValidationPipe } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { Test } from "@nestjs/testing";
import request from "supertest";
import type { App } from "supertest/types";
import { FFD_SYNC_QUEUE } from "../sync-queue.config";
import { FederationLinkClient } from "./federation-link.client";
import { FederationLinkController } from "./federation-link.controller";

const SECRET = "s".repeat(32);
const NOTICE = {
  version: 1,
  changed: [{ competition: "trial-1", what: "inscriptions" }],
};

describe("FederationLinkController", () => {
  let app: INestApplication<App>;
  const queue = { addBulk: jest.fn() };
  const link = { isEnabled: jest.fn() };

  beforeAll(async () => {
    const module = await Test.createTestingModule({
      controllers: [FederationLinkController],
      providers: [
        { provide: getQueueToken(FFD_SYNC_QUEUE), useValue: queue },
        { provide: FederationLinkClient, useValue: link },
        {
          provide: ConfigService,
          useValue: new ConfigService({ "ffd.linkSecret": SECRET }),
        },
      ],
    }).compile();
    app = module.createNestApplication();
    app.useGlobalPipes(
      new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true }),
    );
    await app.init();
  });
  afterAll(() => app.close());
  beforeEach(() => {
    jest.clearAllMocks();
    link.isEnabled.mockReturnValue(true);
  });

  const post = (body: object, bearer?: string) => {
    const sent = request(app.getHttpServer()).post("/federation/changes");
    if (bearer) void sent.set("Authorization", `Bearer ${bearer}`);
    return sent.send(body);
  };

  it("queues what has changed", async () => {
    await post(NOTICE, SECRET).expect(202, { jobs: 1 });
    expect(queue.addBulk).toHaveBeenCalledWith([
      expect.objectContaining({
        name: "federation-change",
        data: { competition: "trial-1", what: "inscriptions" },
      }),
    ]);
  });

  it("does not exist without a link", async () => {
    link.isEnabled.mockReturnValue(false);
    await post(NOTICE, SECRET).expect(404);
  });

  it("refuses a missing or wrong secret", async () => {
    await post(NOTICE).expect(401);
    await post(NOTICE, "autre").expect(401);
    expect(queue.addBulk).not.toHaveBeenCalled();
  });

  it.each([
    ["another version", { ...NOTICE, version: 2 }],
    [
      "a path as an identifier",
      { version: 1, changed: [{ competition: "../x", what: "resultats" }] },
    ],
    [
      "an unknown change",
      { version: 1, changed: [{ competition: "x", what: "tout" }] },
    ],
  ])("refuses %s", async (_, body) => {
    await post(body, SECRET).expect(400);
    expect(queue.addBulk).not.toHaveBeenCalled();
  });
});
