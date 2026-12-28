import { INestApplication } from "@nestjs/common";
import { ConfigModule } from "@nestjs/config";
import { Test } from "@nestjs/testing";
import request from "supertest";
import { WorkshopQueryService } from "../src/competitions/workshops/workshop-query.service";
import { FederalEventsController } from "../src/competitions/workshops/federal-events.controller";
import { WorkshopsController } from "../src/competitions/workshops/workshops.controller";
import { PrismaModule } from "../src/prisma/prisma.module";
import { PrismaService } from "../src/prisma/prisma.service";

const DAY_MS = 24 * 60 * 60 * 1000;

describe("Events of the federal calendar (#1344, #1443, integration, real DB)", () => {
  const prefix = `ws-${Date.now()}`;
  let app: INestApplication;
  let prisma: PrismaService;

  beforeAll(async () => {
    const module = await Test.createTestingModule({
      imports: [ConfigModule.forRoot({ isGlobal: true }), PrismaModule],
      controllers: [WorkshopsController, FederalEventsController],
      providers: [WorkshopQueryService],
    }).compile();
    app = module.createNestApplication();
    await app.init();
    prisma = module.get(PrismaService);
    const at = (days: number) => new Date(Date.now() + days * DAY_MS);
    await prisma.workshop.createMany({
      data: [
        { title: "Loin", type: "Stage", startsAt: at(20), endsAt: at(21) },
        {
          title: "Proche",
          type: "Stage",
          startsAt: at(2),
          endsAt: null,
          city: "Lyon",
        },
        { title: "Sans type", startsAt: at(6), endsAt: null },
        { title: "Commencé", type: "Stage", startsAt: at(-3), endsAt: at(1) },
        { title: "Juges", type: "Formation", startsAt: at(5), endsAt: null },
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

  it("lists the workshops to come, and no other event, without an account", async () => {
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

  it("lists every event to come with its type, the next one first (#1443)", async () => {
    const { body } = await request(app.getHttpServer())
      .get("/federal-events")
      .expect(200);
    expect(
      (body as { title: string; type: string | null }[]).map((e) => [
        e.title,
        e.type,
      ]),
    ).toEqual([
      ["Commencé", "Stage"],
      ["Proche", "Stage"],
      ["Juges", "Formation"],
      ["Sans type", null],
      ["Loin", "Stage"],
    ]);
  });
});
