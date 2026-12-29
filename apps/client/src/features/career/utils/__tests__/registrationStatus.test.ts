import {
  registrationStatusLabel,
  shownRegistrationStatus,
  spokenRegistrationStatus,
} from "../registrationStatus";

const registration = (status: string, competitionStatus: string) => ({
  status,
  competition: {
    id: "c1",
    title: "Open fictif",
    date: "2099-03-14",
    location: "Lyon",
    status: competitionStatus,
  },
});

it.each([
  ["CONFIRMED", "UPCOMING", "Confirmée", "inscription confirmée"],
  ["CANCELLED", "UPCOMING", "Annulée", "inscription annulée"],
  ["CONFIRMED", "CANCELLED", "Annulée", "compétition annulée"],
])(
  "%s in a competition %s (#1500)",
  (status, competitionStatus, label, spoken) => {
    const r = registration(status, competitionStatus);
    expect(registrationStatusLabel(shownRegistrationStatus(r))).toBe(label);
    expect(spokenRegistrationStatus(r)).toBe(spoken);
  },
);
