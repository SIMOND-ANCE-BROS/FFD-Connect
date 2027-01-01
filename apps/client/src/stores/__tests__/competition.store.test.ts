import api from "../../services/api";
import { defaultCompetitionRepository } from "../competition.store";

describe("competition repository", () => {
  it("leaves the partner's name out of the registrations kept on the phone (#1551)", async () => {
    const get = jest.spyOn(api, "get").mockResolvedValue({
      data: [{ id: "r1", eventId: "e1", partnerName: "Léa Martin" }],
    });
    await expect(
      defaultCompetitionRepository.getUserRegistrations(),
    ).resolves.toEqual([{ id: "r1", eventId: "e1" }]);
    get.mockRestore();
  });
});
