import type { RequestWithUser } from "../auth/interfaces/jwt-payload.interface";
import { MyCapabilitiesController } from "./my-capabilities.controller";
import { MyCapabilitiesQueryService } from "./my-capabilities.query-service";

describe("MyCapabilitiesController (#1026)", () => {
  it("returns the capabilities of the connected user", async () => {
    const query = { getMyCapabilities: jest.fn().mockResolvedValue(["TEAM"]) };
    const controller = new MyCapabilitiesController(
      query as unknown as MyCapabilitiesQueryService,
    );
    await expect(
      controller.getMyCapabilities({
        user: { userId: "u1" },
      } as RequestWithUser),
    ).resolves.toEqual({ capabilities: ["TEAM"] });
    expect(query.getMyCapabilities).toHaveBeenCalledWith("u1");
  });
});
