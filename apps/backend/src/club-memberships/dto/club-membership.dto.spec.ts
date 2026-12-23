import { plainToInstance } from "class-transformer";
import { validateSync } from "class-validator";
import {
  ChooseMembershipDto,
  RecordMembershipDto,
  SaveMembershipCampaignDto,
} from "./club-membership.dto";

const PLAN_ID = "8f7a1f0e-3f3b-4c3e-9a51-0d4a6f6f2b11";

const errorsOf = <T extends object>(type: new () => T, body: object) =>
  validateSync(plainToInstance(type, body)).map((error) => error.property);

describe("club membership DTOs (#647)", () => {
  it.each([
    ["a blank label", { label: "   ", priceCents: 100 }],
    ["a negative price", { label: "A", priceCents: -1 }],
    ["a price in euros with decimals", { label: "A", priceCents: 12.5 }],
    ["an absurd price", { label: "A", priceCents: 1_000_001 }],
    ["an id that is not one", { id: "x", label: "A", priceCents: 1 }],
  ])("refuses a plan with %s", (_, plan) => {
    expect(
      errorsOf(SaveMembershipCampaignDto, { isOpen: true, plans: [plan] }),
    ).toEqual(["plans"]);
  });

  it("accepts a free plan and trims its label", () => {
    const dto = plainToInstance(SaveMembershipCampaignDto, {
      isOpen: false,
      plans: [{ label: " Bénévole ", priceCents: 0 }],
    });
    expect(validateSync(dto)).toEqual([]);
    expect(dto.plans[0].label).toBe("Bénévole");
  });

  it("refuses more than 20 plans", () => {
    const plans = Array.from({ length: 21 }, () => ({
      label: "A",
      priceCents: 1,
    }));
    expect(
      errorsOf(SaveMembershipCampaignDto, { isOpen: true, plans }),
    ).toEqual(["plans"]);
  });

  it("nobody declares an online payment by hand", () => {
    const body = { planId: PLAN_ID, paymentMethod: "ONLINE", status: "PAID" };
    expect(errorsOf(ChooseMembershipDto, body)).toEqual(["paymentMethod"]);
    expect(errorsOf(RecordMembershipDto, body)).toEqual(["paymentMethod"]);
    expect(
      errorsOf(RecordMembershipDto, { ...body, paymentMethod: "CHECK" }),
    ).toEqual([]);
  });
});
