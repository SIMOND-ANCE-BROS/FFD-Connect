/**
 * Ajout au calendrier (#298, #1504) : la fiche du téléphone, préremplie, sans
 * lire le calendrier de la personne.
 */
import { Alert, Platform } from "react-native";
import * as Calendar from "expo-calendar/legacy";
import {
  addCompetitionToCalendar,
  addFederalEventToCalendar,
} from "../addToCalendar";

jest.mock("expo-calendar/legacy", () => ({
  requestCalendarPermissionsAsync: jest.fn(),
  createEventInCalendarAsync: jest.fn(),
  CalendarDialogResultActions: { saved: "saved" },
}));

jest.mock("expo", () => ({ PermissionStatus: { GRANTED: "granted" } }));

const requestPermission = Calendar.requestCalendarPermissionsAsync as jest.Mock;
const openForm = Calendar.createEventInCalendarAsync as jest.Mock;

const DETAILS = {
  title: "Open de Lyon",
  date: "2026-09-12T09:00:00.000Z",
  address: "12 rue de la Danse",
  zipCode: "69003",
  city: "Lyon",
  location: "Lyon",
  description: "Compétition régionale",
};

let alertSpy: jest.SpyInstance;
let version: jest.SpyInstance;

beforeEach(() => {
  jest.clearAllMocks();
  alertSpy = jest.spyOn(Alert, "alert").mockImplementation(() => {});
  version = jest.spyOn(Platform, "Version", "get").mockReturnValue("18.7");
  openForm.mockResolvedValue({ action: "saved", id: null });
});

afterEach(() => {
  alertSpy.mockRestore();
  version.mockRestore();
});

describe("addCompetitionToCalendar", () => {
  it("opens the phone's screen filled in (+8h, full address), without asking for access", async () => {
    await addCompetitionToCalendar(DETAILS);

    expect(requestPermission).not.toHaveBeenCalled();
    expect(openForm).toHaveBeenCalledWith({
      title: "Open de Lyon",
      startDate: new Date("2026-09-12T09:00:00.000Z"),
      endDate: new Date("2026-09-12T17:00:00.000Z"),
      location: "12 rue de la Danse, 69003 Lyon",
      notes: "Compétition régionale",
      timeZone: "Europe/Paris",
    });
    expect(alertSpy).toHaveBeenCalledWith("Succès", "Ajouté au calendrier");
  });

  it.each(["canceled", "deleted", "done"])(
    "says nothing when the screen is closed without a known save (%s)",
    async (action) => {
      openForm.mockResolvedValue({ action, id: null });

      await addCompetitionToCalendar(DETAILS);

      expect(alertSpy).not.toHaveBeenCalled();
    },
  );

  it("iOS 16 only: asks for access first, and stops when refused", async () => {
    version.mockReturnValue("16.7.1");
    requestPermission.mockResolvedValue({ status: "denied" });
    await addCompetitionToCalendar(DETAILS);
    expect(openForm).not.toHaveBeenCalled();
    expect(alertSpy).toHaveBeenCalledWith(
      "Permission requise",
      expect.stringContaining("calendrier"),
    );

    requestPermission.mockResolvedValue({ status: "granted" });
    await addCompetitionToCalendar(DETAILS);
    expect(openForm).toHaveBeenCalledTimes(1);
  });

  it("sans adresse : utilise location tel quel", async () => {
    await addCompetitionToCalendar({
      ...DETAILS,
      address: undefined,
      zipCode: undefined,
      city: undefined,
    });

    expect(openForm).toHaveBeenCalledWith(
      expect.objectContaining({ location: "Lyon" }),
    );
  });

  it("no calendar app: an error, no crash", async () => {
    openForm.mockRejectedValue(new Error("boom"));

    await addCompetitionToCalendar(DETAILS);

    expect(alertSpy).toHaveBeenCalledWith(
      "Erreur",
      "Impossible d'ouvrir le calendrier.",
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

  it("whole days, at noon on the phone's own clock, last day included", async () => {
    await addFederalEventToCalendar(EVENT);

    expect(openForm).toHaveBeenCalledWith({
      title: "Stage de danses latines",
      allDay: true,
      startDate: new Date(2027, 2, 5, 12),
      endDate: new Date(2027, 2, 7, 12),
      location: "Lyon",
      notes: "Club Exemple\nhttps://stage.example.org",
    });
  });

  it("Android: one day, no access asked", async () => {
    const os = jest.replaceProperty(Platform, "OS", "android");
    version.mockReturnValue(11);

    await addFederalEventToCalendar({
      ...EVENT,
      endsAt: null,
      organizer: null,
      url: null,
      city: null,
    });
    os.restore();

    expect(requestPermission).not.toHaveBeenCalled();
    expect(openForm).toHaveBeenCalledWith({
      title: "Stage de danses latines",
      allDay: true,
      startDate: new Date(2027, 2, 5, 12),
      endDate: new Date(2027, 2, 5, 12),
      location: undefined,
      notes: undefined,
    });
  });
});
