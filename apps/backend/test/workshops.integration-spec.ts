import { INestApplication } from "@nestjs/common";
import { ConfigModule } from "@nestjs/config";
import { Test } from "@nestjs/testing";
import request from "supertest";
import { WorkshopQueryService } from "../src/competitions/workshops/workshop-query.service";
import { WorkshopsController } from "../src/competitions/workshops/workshops.controller";
import { PrismaModule } from "../src/prisma/prisma.module";
import { PrismaService } from "../src/prisma/prisma.service";

const DAY_MS = 24 * 60 * 60 * 1000;

describe("GET /workshops (#1344, integration, real DB)", () => {
  const prefix = `ws-${Date.now()}`;
  let app: INestApplication;
  let prisma: PrismaService;

  beforeAll(async () => {
    const module = await Test.createTestingModule({
      imports: [ConfigModule.forRoot({ isGlobal: true }), PrismaModule],
      controllers: [WorkshopsController],
      providers: [WorkshopQueryService],
    }).compile();
    app = module.createNestApplication();
    await app.init();
    prisma = module.get(PrismaService);
    const at = (days: number) => new Date(Date.now() + days * DAY_MS);
    await prisma.workshop.createMany({
      data: [
        { title: "Loin", startsAt: at(20), endsAt: at(21) },
        { title: "Proche", startsAt: at(2), endsAt: null, city: "Lyon" },
        { title: "Commencé", startsAt: at(-3), endsAt: at(1) },
        { title: "Fini", startsAt: at(-9), endsAt: at(-8) },
        { title: "Fini, un jour", startsAt: at(-2), endsAt: null },
      ].map((row, i) => ({ ...row, ffdId: `${prefix}-${i}` })),
    });
  });

  afterAll(async () => {
    await prisma.workshop.deleteMany({
      where: { ffdId: { startsWith: prefix } },
    });
    await app.close();
  });

  it("lists the workshops to come, the next one first, without an account", async () => {
    const { body } = await request(app.getHttpServer())
      .get("/workshops")
      .expect(200);
    expect((body as { title: string }[]).map((w) => w.title)).toEqual([
      "Commencé",
      "Proche",
      "Loin",
    ]);
    expect(Object.keys((body as object[])[0]).sort()).toEqual(
      ["city", "endsAt", "id", "organizer", "startsAt", "title", "url"].sort(),
    );
  });
});
