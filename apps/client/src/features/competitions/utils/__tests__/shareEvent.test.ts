import { Alert } from "react-native";
import { ShareAdapter } from "../../../../utils/platform-adapters";
import { shareEvent, shareMessage } from "../shareEvent";

jest.mock("../../../../utils/platform-adapters", () => ({
  ShareAdapter: { open: jest.fn() },
}));

const open = jest.mocked(ShareAdapter.open);
const event = {
  title: "Stage de danses latines",
  startsAt: "2027-03-05T09:00:00.000Z",
  endsAt: "2027-03-07T16:00:00.000Z",
  place: "Lyon",
  url: "https://stage.example.org",
};

describe("shareEvent (#1460)", () => {
  const alert = jest.spyOn(Alert, "alert").mockImplementation(() => {});
  beforeEach(() => jest.clearAllMocks());

  it("sends the name, the dates, the place and the link", async () => {
    open.mockResolvedValue({ action: "sharedAction" });
    await shareEvent(event);
    expect(open).toHaveBeenCalledWith({
      title: event.title,
      message:
        "Stage de danses latines\nDu 5 au 7 mars 2027\nLyon\nhttps://stage.example.org",
    });
  });

  it("leaves out what is unknown", () => {
    expect(
      shareMessage({ title: "Open", startsAt: event.startsAt, place: null }),
    ).toBe("Open\n5 mars 2027");
  });

  it("says nothing when the sheet is closed", async () => {
    open.mockRejectedValue(
      Object.assign(new Error("closed"), { name: "AbortError" }),
    );
    await shareEvent(event);
    expect(alert).not.toHaveBeenCalled();
  });

  it("says when sharing is not possible", async () => {
    open.mockRejectedValue(new Error("unavailable"));
    await shareEvent(event);
    expect(alert).toHaveBeenCalledWith(
      "Erreur",
      "Impossible d'ouvrir le partage.",
    );
  });
});
