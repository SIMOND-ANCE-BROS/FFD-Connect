import { eventLine, eventMappings, eventsSummary } from "../topTurnierEvents";

const event = (status: string, more: object = {}) => ({
  folder: `f-${status}`,
  label: "OC, Sen.I/II Standard",
  status,
  eventName: null,
  exact: null,
  message: null,
  ...more,
});

describe("topTurnierEvents (#786)", () => {
  it("reads the events of a report or a refusal, ignoring anything else", () => {
    for (const body of [null, "x", {}, { events: "x" }]) {
      expect(eventMappings(body)).toEqual([]);
    }
    expect(
      eventMappings({
        events: [event("MATCHED"), event("WHAT"), { folder: 1 }, null],
      }),
    ).toEqual([event("MATCHED")]);
  });

  it("words the summary and each event", () => {
    const events = eventMappings({
      events: [
        event("MATCHED", { eventName: "Standard Senior 1", exact: false }),
        event("MATCHED", { eventName: "Latines Adultes", exact: true }),
        event("INVALID", { message: "classement vide" }),
      ],
    });
    expect(eventsSummary(events)).toBe("2 épreuves reconnues sur 3");
    expect(events.map(eventLine)).toEqual([
      "OC, Sen.I/II Standard : reconnue, Standard Senior 1, classes d'âge réunies, vérifiez l'épreuve",
      "OC, Sen.I/II Standard : reconnue, Latines Adultes",
      "OC, Sen.I/II Standard : illisible, classement vide",
    ]);
  });
});
