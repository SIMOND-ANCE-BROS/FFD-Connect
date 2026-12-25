import * as bcrypt from "bcrypt";
import { hashPassword, verifyPassword } from "./password-hash";

jest.mock("bcrypt", () => ({ hash: jest.fn(), compare: jest.fn() }));

const hash = bcrypt.hash as unknown as jest.Mock;
const compare = bcrypt.compare as unknown as jest.Mock;

describe("password-hash (#1336)", () => {
  beforeEach(() => jest.resetAllMocks());

  it("never runs two computations at once, and keeps the order", async () => {
    let running = 0;
    let peak = 0;
    const order: string[] = [];
    const slow =
      <T>(result: T) =>
      async (password: string) => {
        running += 1;
        peak = Math.max(peak, running);
        await new Promise((resolve) => setTimeout(resolve, 5));
        order.push(password);
        running -= 1;
        return result;
      };
    hash.mockImplementation(slow("hashed"));
    compare.mockImplementation(slow(true));

    await expect(
      Promise.all([
        verifyPassword("a", "x"),
        hashPassword("b", 12),
        verifyPassword("c", "x"),
      ]),
    ).resolves.toEqual([true, "hashed", true]);
    expect(peak).toBe(1);
    expect(order).toEqual(["a", "b", "c"]);
  });

  it("reports a failure to its caller only", async () => {
    compare.mockRejectedValueOnce(new Error("bad hash"));
    compare.mockResolvedValueOnce(false);
    const failed = verifyPassword("a", "broken");
    const next = verifyPassword("b", "x");
    await expect(failed).rejects.toThrow("bad hash");
    await expect(next).resolves.toBe(false);
  });
});
