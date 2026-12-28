/**
 * Ajout au calendrier (#298) — permission, choix du calendrier, création
 * d'événement, feedback utilisateur.
 */
import { Alert, Platform } from "react-native";
import * as Calendar from "expo-calendar/legacy";
import {
  addCompetitionToCalendar,
  addFederalEventToCalendar,
} from "../addToCalendar";

jest.mock("expo-calendar/legacy", () => ({
  requestCalendarPermissionsAsync: jest.fn(),
  getCalendarsAsync: jest.fn(),
  getEventsAsync: jest.fn(),
  createEventAsync: jest.fn(),
  EntityTypes: { EVENT: "event" },
}));

jest.mock("expo", () => ({
  PermissionStatus: {
    GRANTED: "granted",
    DENIED: "denied",
    UNDETERMINED: "undetermined",
  },
}));

const requestPermission = Calendar.requestCalendarPermissionsAsync as jest.Mock;
const getCalendars = Calendar.getCalendarsAsync as jest.Mock;
const getEvents = Calendar.getEventsAsync as jest.Mock;
const createEvent = Calendar.createEventAsync as jest.Mock;

const DETAILS = {
  title: "Open de Lyon",
  date: "2026-09-12T09:00:00.000Z",
  address: "12 rue de la Danse",
  zipCode: "69003",
  city: "Lyon",
  location: "Lyon",
  description: "Compétition régionale",
};

// iOS par défaut en jest (Platform.OS === "ios") : le calendrier "Default".
const IOS_DEFAULT_CALENDAR = {
  id: "cal-1",
  allowsModifications: true,
  source: { name: "Default" },
  isPrimary: false,
};

let alertSpy: jest.SpyInstance;

beforeEach(() => {
  jest.clearAllMocks();
  alertSpy = jest.spyOn(Alert, "alert").mockImplementation(() => {});
  requestPermission.mockResolvedValue({ status: "granted" });
  getCalendars.mockResolvedValue([IOS_DEFAULT_CALENDAR]);
  getEvents.mockResolvedValue([]); // par défaut : pas de doublon existant
  createEvent.mockResolvedValue("event-1");
});

afterEach(() => {
  alertSpy.mockRestore();
});

describe("addCompetitionToCalendar", () => {
  it("crée l'événement dans le calendrier par défaut (+8h, lieu complet)", async () => {
    await addCompetitionToCalendar(DETAILS);

    expect(createEvent).toHaveBeenCalledWith(
      "cal-1",
      expect.objectContaining({
        title: "Open de Lyon",
        location: "12 rue de la Danse, 69003 Lyon",
        notes: "Compétition régionale",
        timeZone: "Europe/Paris",
      }),
    );
    const { startDate, endDate } = createEvent.mock.calls[0][1];
    expect(endDate.getTime() - startDate.getTime()).toBe(8 * 60 * 60 * 1000);
    expect(alertSpy).toHaveBeenCalledWith("Succès", "Ajouté au calendrier");
  });

  it("permission refusée : alerte, aucun événement créé", async () => {
    requestPermission.mockResolvedValue({ status: "denied" });

    await addCompetitionToCalendar(DETAILS);

    expect(createEvent).not.toHaveBeenCalled();
    expect(alertSpy).toHaveBeenCalledWith(
      "Permission requise",
      expect.stringContaining("calendrier"),
    );
  });

  it("aucun calendrier modifiable : alerte d'erreur", async () => {
    getCalendars.mockResolvedValue([
      { id: "cal-ro", allowsModifications: false, source: { name: "Default" } },
    ]);

    await addCompetitionToCalendar(DETAILS);

    expect(createEvent).not.toHaveBeenCalled();
    expect(alertSpy).toHaveBeenCalledWith(
      "Erreur",
      "Aucun calendrier disponible.",
    );
  });

  it("retombe sur n'importe quel calendrier modifiable si pas de Default", async () => {
    getCalendars.mockResolvedValue([
      {
        id: "cal-2",
        allowsModifications: true,
        source: { name: "iCloud" },
        isPrimary: false,
      },
    ]);

    await addCompetitionToCalendar(DETAILS);

    expect(createEvent).toHaveBeenCalledWith("cal-2", expect.anything());
  });

  it("sans adresse : utilise location tel quel", async () => {
    await addCompetitionToCalendar({
      ...DETAILS,
      address: undefined,
      zipCode: undefined,
      city: undefined,
    });

    expect(createEvent).toHaveBeenCalledWith(
      "cal-1",
      expect.objectContaining({ location: "Lyon" }),
    );
  });

  it("doublon : événement déjà présent → n'en recrée pas un second", async () => {
    getEvents.mockResolvedValue([
      { title: "Open de Lyon", startDate: "2026-09-12T09:00:00.000Z" },
    ]);

    await addCompetitionToCalendar(DETAILS);

    expect(createEvent).not.toHaveBeenCalled();
    expect(alertSpy).toHaveBeenCalledWith(
      "Déjà ajouté",
      expect.stringContaining("déjà"),
    );
  });

  it("erreur API : alerte d'erreur, pas de crash", async () => {
    createEvent.mockRejectedValue(new Error("boom"));

    await addCompetitionToCalendar(DETAILS);

    expect(alertSpy).toHaveBeenCalledWith(
      "Erreur",
      "Impossible d'ajouter au calendrier.",
    );
  });
});

describe("addFederalEventToCalendar (#1460)", () => {
  const EVENT = {
    title: "Stage de danses latines",
    // Midnight in Paris: still the day before in UTC.
    startsAt: "2027-03-04T23:00:00.000Z",
    endsAt: "2027-03-07T16:00:00.000Z",
    city: "Lyon",
    organizer: "Club Exemple",
    url: "https://stage.example.org",
  };

  it("iOS: whole days, on the phone's own calendar, last day included", async () => {
    await addFederalEventToCalendar(EVENT);

    expect(createEvent).toHaveBeenCalledWith(
      "cal-1",
      expect.objectContaining({
        title: "Stage de danses latines",
        allDay: true,
        startDate: new Date(2027, 2, 5),
        endDate: new Date(2027, 2, 7),
        location: "Lyon",
        notes: "Club Exemple\nhttps://stage.example.org",
      }),
    );
  });

  it("Android: UTC days, up to the day after the last one", async () => {
    const os = jest.replaceProperty(Platform, "OS", "android");
    getCalendars.mockResolvedValue([
      { id: "cal-a", allowsModifications: true, isPrimary: true, source: {} },
    ]);

    await addFederalEventToCalendar({
      ...EVENT,
      endsAt: null,
      organizer: null,
      url: null,
      city: null,
    });
    os.restore();

    expect(createEvent).toHaveBeenCalledWith("cal-a", {
      title: "Stage de danses latines",
      allDay: true,
      startDate: new Date("2027-03-05T00:00:00.000Z"),
      endDate: new Date("2027-03-06T00:00:00.000Z"),
      timeZone: "UTC",
      location: undefined,
      notes: undefined,
    });
  });

  it.each(["ios", "android"] as const)(
    "%s: adding it twice keeps one entry, however long it lasts",
    async (platform) => {
      const os = jest.replaceProperty(Platform, "OS", platform);
      const saved: { title: string; startDate: Date; endDate: Date }[] = [];
      createEvent.mockImplementation((_id, entry) => {
        saved.push(entry);
        return Promise.resolve("event-1");
      });
      // As on Android: only the entries that end inside the window.
      getEvents.mockImplementation((_ids, from: Date, to: Date) =>
        Promise.resolve(
          saved.filter((e) => e.startDate >= from && e.endDate <= to),
        ),
      );

      await addFederalEventToCalendar(EVENT);
      await addFederalEventToCalendar(EVENT);
      os.restore();

      expect(saved).toHaveLength(1);
      expect(alertSpy).toHaveBeenLastCalledWith(
        "Déjà ajouté",
        "Cet événement est déjà dans votre calendrier.",
      );
    },
  );
});
