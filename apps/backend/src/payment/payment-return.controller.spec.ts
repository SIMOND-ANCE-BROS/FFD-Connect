import { NotFoundException, type INestApplication } from "@nestjs/common";
import { Test } from "@nestjs/testing";
import request from "supertest";
import type { App } from "supertest/types";
import { PaymentReturnController } from "./payment-return.controller";

describe("PaymentReturnController", () => {
  let app: INestApplication<App>;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      controllers: [PaymentReturnController],
    }).compile();
    app = moduleRef.createNestApplication();
    await app.init();
  });

  afterAll(() => app.close());

  it.each([
    ["success", "Paiement transmis"],
    ["back", "Paiement interrompu"],
    ["error", "Le paiement n'a pas abouti"],
  ])("shows the %s page with a way back to the app", async (outcome, title) => {
    const response = await request(app.getHttpServer())
      .get(`/payment/return/${outcome}`)
      .expect(200)
      .expect("Content-Type", /text\/html/);
    expect(response.text).toContain(`<h1>${title}</h1>`);
    expect(response.text).toContain('href="ffdconnect://main"');
  });

  it("never echoes what HelloAsso puts in the query", async () => {
    const response = await request(app.getHttpServer())
      .get("/payment/return/error")
      .query({ error: "<script>x</script>", checkoutIntentId: "987654" })
      .expect(200);
    expect(response.text).not.toContain("<script>");
    expect(response.text).not.toContain("987654");
  });

  it("answers 404 for an unknown outcome", () => {
    expect(() => new PaymentReturnController().show("constructor")).toThrow(
      NotFoundException,
    );
  });
});
