import * as Notifications from "expo-notifications";
import {
  eveReminderDate,
  planWaitingEveReminders,
  syncCompetitionEveReminder,
  syncCompetitionEveReminders,
} from "../competitionEveReminder";
import { isSameSession } from "../sessionGeneration";

jest.mock("../sessionGeneration", () => ({
  currentSessionGeneration: jest.fn(() => 1),
  isSameSession: jest.fn(() => true),
}));

const getPermissions = Notifications.getPermissionsAsync as jest.Mock;
const requestPermissions = Notifications.requestPermissionsAsync as jest.Mock;
const schedule = Notifications.scheduleNotificationAsync as jest.Mock;
const cancel = Notifications.cancelScheduledNotificationAsync as jest.Mock;
const allScheduled =
  Notifications.getAllScheduledNotificationsAsync as jest.Mock;
const sameSession = isSameSession as jest.Mock;

const competition = {
  id: "comp-1",
  title: "Open de Printemps",
  date: "2099-03-14T08:00:00.000Z",
  location: "Lyon",
  status: "UPCOMING",
};
const confirmed = { status: "CONFIRMED", competition };

beforeEach(() => {
  jest.clearAllMocks();
  getPermissions.mockResolvedValue({ status: "granted" });
  schedule.mockResolvedValue("id");
  cancel.mockResolvedValue(undefined);
  allScheduled.mockResolvedValue([]);
  sameSession.mockReturnValue(true);
});

describe("eveReminderDate", () => {
  it.each([
    ["winter", "2027-01-16T08:00:00Z", "2027-01-15T17:00:00.000Z"],
    ["summer", "2027-06-19T08:00:00Z", "2027-06-18T16:00:00.000Z"],
    // Midnight in Paris is still the day before in UTC.
    ["Paris midnight", "2027-06-18T22:00:00Z", "2027-06-18T16:00:00.000Z"],
    // The clocks change in the night before the competition.
    ["clock change", "2027-03-28T08:00:00Z", "2027-03-27T17:00:00.000Z"],
  ])("is 18:00 in Paris the day before (%s)", (_name, date, expected) => {
    expect(eveReminderDate(date)?.toISOString()).toBe(expected);
  });

  it("is null for an unreadable date", () => {
    expect(eveReminderDate("")).toBeNull();
  });
});

describe("syncCompetitionEveReminders (#1459)", () => {
  it("plans one reminder per competition, opening it when touched", async () => {
    await syncCompetitionEveReminders([confirmed, confirmed]);

    expect(schedule).toHaveBeenCalledTimes(1);
    expect(schedule).toHaveBeenCalledWith({
      identifier: "competition_eve_comp-1",
      content: {
        title: "Compétition demain",
        body: "Open de Printemps, à Lyon",
        data: { competitionId: "comp-1" },
      },
      trigger: expect.objectContaining({
        date: new Date("2099-03-13T17:00:00.000Z"),
      }),
    });
  });

  it.each([
    ["not confirmed yet", { ...confirmed, status: "PENDING" }],
    ["cancelled registration", { ...confirmed, status: "CANCELLED" }],
    [
      "cancelled competition",
      { ...confirmed, competition: { ...competition, status: "CANCELLED" } },
    ],
    [
      "past competition",
      { ...confirmed, competition: { ...competition, date: "2020-01-01" } },
    ],
  ])("plans nothing: %s", async (_name, registration) => {
    await syncCompetitionEveReminders([registration]);
    expect(schedule).not.toHaveBeenCalled();
  });

  it("drops only the reminders of competitions no longer listed", async () => {
    allScheduled.mockResolvedValue([
      { identifier: "competition_eve_comp-1" },
      { identifier: "competition_eve_gone" },
      { identifier: "a-deadline-reminder" },
    ]);
    await syncCompetitionEveReminders([confirmed]);
    expect(cancel.mock.calls).toEqual([["competition_eve_gone"]]);
  });

  it("never asks for the permission", async () => {
    getPermissions.mockResolvedValue({ status: "undetermined" });
    await syncCompetitionEveReminders([confirmed]);
    expect(requestPermissions).not.toHaveBeenCalled();
    expect(schedule).not.toHaveBeenCalled();
  });

  it("plans them once the permission is given, for the same session only", async () => {
    getPermissions.mockResolvedValue({ status: "undetermined" });
    await syncCompetitionEveReminders([confirmed]);
    getPermissions.mockResolvedValue({ status: "granted" });
    await planWaitingEveReminders();
    expect(schedule).toHaveBeenCalledTimes(1);
    await planWaitingEveReminders();
    expect(schedule).toHaveBeenCalledTimes(1);

    getPermissions.mockResolvedValue({ status: "undetermined" });
    await syncCompetitionEveReminders([confirmed]);
    getPermissions.mockResolvedValue({ status: "granted" });
    sameSession.mockReturnValue(false);
    await planWaitingEveReminders();
    expect(schedule).toHaveBeenCalledTimes(1);
  });

  it("leaves nothing behind when the session ends meanwhile", async () => {
    sameSession.mockReturnValueOnce(true).mockReturnValue(false);
    await syncCompetitionEveReminders([confirmed]);
    expect(cancel).toHaveBeenCalledWith("competition_eve_comp-1");
  });

  it("never throws", async () => {
    allScheduled.mockRejectedValue(new Error("unavailable"));
    await expect(
      syncCompetitionEveReminders([confirmed]),
    ).resolves.toBeUndefined();
  });
});

describe("syncCompetitionEveReminder", () => {
  beforeEach(() => {
    allScheduled.mockResolvedValue([
      { identifier: "competition_eve_comp-1" },
      { identifier: "competition_eve_other" },
    ]);
  });

  it("plans the reminder and leaves the other competitions alone", async () => {
    await syncCompetitionEveReminder(competition, true);
    expect(schedule).toHaveBeenCalledTimes(1);
    expect(cancel).not.toHaveBeenCalled();
  });

  it("drops the reminder once unregistered", async () => {
    await syncCompetitionEveReminder(competition, false);
    expect(schedule).not.toHaveBeenCalled();
    expect(cancel.mock.calls).toEqual([["competition_eve_comp-1"]]);
  });
});
