import { notificationTargetOf } from "../notificationTarget";

describe("notificationTargetOf", () => {
  it("ouvre la compétition désignée par la charge utile", () => {
    expect(notificationTargetOf({ competitionId: "comp-42" })).toEqual({
      screen: "CompetitionDetail",
      params: { competitionId: "comp-42" },
    });
  });

  it("ignore les champs qui l'accompagnent", () => {
    expect(
      notificationTargetOf({
        type: "registration_confirmed_by_club",
        competitionId: "comp-7",
        eventId: "ev-1",
        registrationId: "reg-1",
      }),
    ).toEqual({
      screen: "CompetitionDetail",
      params: { competitionId: "comp-7" },
    });
  });

  it("opens the proof screen on a decision about my licence (#987)", () => {
    for (const status of ["APPROVED", "REJECTED", "WITHDRAWN"]) {
      expect(
        notificationTargetOf({ type: "LICENSE_CLAIM_DECISION", status }),
      ).toEqual({ screen: "LicenseClaim", params: undefined });
    }
    // The administrators' one has no mobile screen.
    expect(
      notificationTargetOf({ type: "LICENSE_CLAIM_TO_REVIEW" }),
    ).toBeNull();
  });

  it("opens the licence renewal screen on a renewal decision (#269)", () => {
    for (const status of ["APPROVED", "REJECTED"]) {
      expect(
        notificationTargetOf({
          type: "LICENSE_RENEWAL_DECISION",
          requestId: "req-1",
          status,
        }),
      ).toEqual({ screen: "LicenseRenewal", params: undefined });
    }
  });

  it("opens the club's refunds due for a refund-owed alert (#516)", () => {
    expect(
      notificationTargetOf({
        type: "club_payment_refund_owed",
        competitionId: "comp-1",
        bookingId: "booking-1",
        orderId: "98765",
      }),
    ).toEqual({ screen: "ClubRefundsDue", params: undefined });
  });

  // Moderation lives in the back-office: no mobile screen to open.
  it("designates nothing for the administrators' renewal to review", () => {
    expect(
      notificationTargetOf({
        type: "LICENSE_RENEWAL_TO_REVIEW",
        requestId: "req-1",
      }),
    ).toBeNull();
  });

  /**
   * `null` n'est pas un échec : une notification de test, un signalement de
   * musique ou un partenariat ne pointent vers aucun écran. Les deux appelants
   * en tirent des conclusions différentes — l'écran ne bouge pas, la push ouvre
   * le centre de notifications.
   */
  it.each([
    ["charge utile de test", { type: "test" }],
    ["type inconnu d'un client plus ancien", { somethingNew: "x" }],
    ["identifiant vide", { competitionId: "" }],
    ["identifiant non-chaîne", { competitionId: 42 }],
    ["objet nul", null],
    ["absent", undefined],
    ["scalaire", "pas un objet"],
    ["tableau", ["competitionId"]],
  ])("ne désigne aucune destination — %s", (_label, data) => {
    expect(notificationTargetOf(data)).toBeNull();
  });

  // Un producteur ajouté côté serveur ne doit pas exiger une nouvelle version
  // de l'application : l'inconnu est ignoré, jamais fatal.
  it("ne lève jamais, quelle que soit la charge utile", () => {
    const hostile = JSON.parse('{"__proto__": {"competitionId": "pwned"}}');
    expect(() => notificationTargetOf(hostile)).not.toThrow();
    expect(notificationTargetOf(hostile)).toBeNull();
  });

  // Couple requests (#875).
  it("opens the club's couples for a couple request to validate", () => {
    expect(
      notificationTargetOf({
        type: "partner_request_to_validate",
        partnerRequestId: "req-1",
      }),
    ).toEqual({ screen: "ClubCouples", params: undefined });
  });

  it.each([
    "partner_request_received",
    "partner_request_accepted",
    "partner_request_declined",
    "partner_request_validated",
    "partner_request_rejected_by_club",
  ])("opens the Career tab for a dancer's %s", (type) => {
    expect(
      notificationTargetOf({
        type,
        partnerRequestId: "req-1",
        partnershipId: "p-1",
      }),
    ).toEqual({ screen: "Main", params: { screen: "Career" } });
  });

  // Partner search (#8).
  it("opens the conversation of a match or a message, else my profile", () => {
    expect(
      notificationTargetOf({ type: "PARTNER_SEARCH", matchId: "m1" }),
    ).toEqual({ screen: "PartnerConversation", params: { matchId: "m1" } });
    expect(notificationTargetOf({ type: "PARTNER_SEARCH" })).toEqual({
      screen: "PartnerSearchMe",
      params: undefined,
    });
  });
});
