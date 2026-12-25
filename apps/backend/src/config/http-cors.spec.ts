import { Controller, INestApplication, Post } from "@nestjs/common";
import { Test } from "@nestjs/testing";
import * as Sentry from "@sentry/nestjs";
import type { PinoLogger } from "nestjs-pino";
import type { Server } from "node:http";
import request from "supertest";
import { HttpExceptionFilter } from "../common/filters/http-exception.filter";
import { corsOriginCheck } from "./http-cors";

jest.mock("@sentry/nestjs", () => ({ captureException: jest.fn() }));

const ALLOWED = "https://app.example.test";
const handled = jest.fn();

@Controller()
class ProbeController {
  @Post("probe")
  probe() {
    handled();
    return { ok: true };
  }
}

describe("corsOriginCheck", () => {
  let app: INestApplication<Server>;

  beforeAll(async () => {
    const module = await Test.createTestingModule({
      controllers: [ProbeController],
    }).compile();
    app = module.createNestApplication();
    app.enableCors({ origin: corsOriginCheck([ALLOWED]), credentials: true });
    const logger = { warn: jest.fn(), error: jest.fn() };
    app.useGlobalFilters(
      new HttpExceptionFilter(logger as unknown as PinoLogger),
    );
    await app.init();
  });

  afterAll(() => app.close());
  beforeEach(() => jest.clearAllMocks());

  it.each(["/probe", "/"])(
    "refuses an unknown origin on %s with a 403, unreported",
    async (path) => {
      const response = await request(app.getHttpServer())
        .post(path)
        .set("Origin", "https://evil.example.test");

      expect(response.status).toBe(403);
      expect(response.headers["access-control-allow-origin"]).toBeUndefined();
      expect(handled).not.toHaveBeenCalled();
      expect(Sentry.captureException).not.toHaveBeenCalled();
    },
  );

  it("refuses the preflight of an unknown origin", async () => {
    const response = await request(app.getHttpServer())
      .options("/probe")
      .set("Origin", "https://evil.example.test")
      .set("Access-Control-Request-Method", "POST");

    expect(response.status).toBe(403);
    expect(response.headers["access-control-allow-origin"]).toBeUndefined();
  });

  it("lets an allowed origin through", async () => {
    const response = await request(app.getHttpServer())
      .post("/probe")
      .set("Origin", ALLOWED);

    expect(response.status).toBe(201);
    expect(response.headers["access-control-allow-origin"]).toBe(ALLOWED);
  });

  it("lets a request without an origin through", async () => {
    await request(app.getHttpServer()).post("/probe").expect(201);
  });
});
