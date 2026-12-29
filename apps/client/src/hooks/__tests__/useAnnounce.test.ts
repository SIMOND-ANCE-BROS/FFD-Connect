import { renderHook } from "@testing-library/react-native";
import { announce } from "../../utils/announce";
import { useAnnounce } from "../useAnnounce";

jest.mock("../../utils/announce", () => ({ announce: jest.fn() }));

describe("useAnnounce (#22)", () => {
  it("speaks a message when it appears and when it changes, not on every render", async () => {
    const { rerender } = await renderHook(
      ({ message }: { message: string | null }) => useAnnounce(message),
      { initialProps: { message: null as string | null } },
    );
    await rerender({ message: "Champ obligatoire" });
    await rerender({ message: "Champ obligatoire" });
    await rerender({ message: "Numéro invalide" });
    const spoken = (announce as jest.Mock).mock.calls
      .map(([message]: [string | null]) => message)
      .filter(Boolean);
    expect(spoken).toEqual(["Champ obligatoire", "Numéro invalide"]);
  });
});
