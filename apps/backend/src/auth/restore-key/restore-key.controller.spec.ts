import type { RequestWithUser } from "../interfaces/jwt-payload.interface";
import { RestoreKeyController } from "./restore-key.controller";
import type { RestoreKeyService } from "./restore-key.service";

describe("RestoreKeyController (#1557)", () => {
  const service = {
    registrationOptions: jest.fn().mockResolvedValue("create-options"),
    register: jest.fn(),
    forget: jest.fn(),
    sessionOptions: jest.fn().mockResolvedValue("get-options"),
    openSession: jest.fn().mockResolvedValue("session"),
  };
  const controller = new RestoreKeyController(
    service as unknown as RestoreKeyService,
  );
  const req = { user: { userId: "u1" } } as RequestWithUser;

  it("always acts for the signed-in account", async () => {
    await expect(controller.options(req)).resolves.toEqual({
      options: "create-options",
    });
    await expect(
      controller.register(req, { refresh_token: "r", response: "{}" }),
    ).resolves.toEqual({ success: true });
    expect(service.registrationOptions).toHaveBeenCalledWith("u1");
    expect(service.register).toHaveBeenCalledWith("u1", "r", "{}");
  });

  it("serves the new phone without an account", async () => {
    await expect(controller.sessionOptions()).resolves.toEqual({
      options: "get-options",
    });
    await expect(controller.session({ response: "{}" })).resolves.toBe(
      "session",
    );
    await expect(controller.forget({ refresh_token: "r" })).resolves.toEqual({
      success: true,
    });
    expect(service.forget).toHaveBeenCalledWith("r");
  });
});
