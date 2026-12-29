import { NotificationType, UserRole } from "@prisma/client";
import {
  CONFIGURABLE_NOTIFICATION_TYPES,
  configurableTypesForRoles,
  isApplicableToRoles,
  isConfigurable,
  isEnabledByDefault,
  NOTIFICATION_CATALOG,
} from "./notification-catalog";

/**
 * Le catalogue EST la documentation du défaut exigé par l'issue #37 (« le
 * défaut appliqué à un compte existant, sans ligne de préférence, est celui
 * documenté »). Ce fichier le fige : changer un défaut doit être un acte
 * délibéré, pas un effet de bord d'une autre modification.
 */
describe("catalogue des notifications", () => {
  describe("défauts documentés", () => {
    /**
     * Opt-out (activé) quand la notification porte sur le dossier de
     * l'utilisateur, le concerne personnellement, ou appelle une action de sa
     * part ; opt-in (désactivé) quand elle se déclenche sur l'activité
     * d'AUTRUI et peut donc arriver en rafale.
     */
    const DOCUMENTED_DEFAULTS: Record<NotificationType, boolean> = {
      [NotificationType.REGISTRATION_STATUS]: true,
      [NotificationType.COMPETITION_RESULTS]: true,
      [NotificationType.NEW_COMPETITION]: true,
      [NotificationType.CLUB_MEMBER_REGISTRATION]: false,
      [NotificationType.CLUB_PARTNERSHIP]: true,
      [NotificationType.CLUB_PAYMENT_RECEIVED]: true,
      [NotificationType.TRACK_REPORT]: true,
      [NotificationType.LICENSE_RENEWAL_TO_REVIEW]: true,
      [NotificationType.TRACK_CORRECTION_DECISION]: true,
      [NotificationType.LICENSE_RENEWAL_DECISION]: true,
      [NotificationType.FEDERATION_ANNOUNCEMENT]: true,
      [NotificationType.CLUB_ANNOUNCEMENT]: true,
      [NotificationType.PARTNER_SEARCH]: true,
      [NotificationType.PARTNER_SEARCH_TO_REVIEW]: true,
      [NotificationType.DIAGNOSTIC_TEST]: true,
    };

    it.each(Object.entries(DOCUMENTED_DEFAULTS))(
      "%s est %s par défaut",
      (type, expected) => {
        expect(isEnabledByDefault(type as NotificationType)).toBe(expected);
      },
    );

    /**
     * Le critère n'est PAS « combien de destinataires » mais « le destinataire
     * est-il concerné ».
     *
     * `NEW_COMPETITION` a longtemps été en opt-in parce qu'on la prenait pour
     * une diffusion générale. Elle n'en est pas une : l'éligibilité est
     * calculée avant l'envoi, discipline, niveau et classe d'âge compris. La
     * laisser désactivée la rendait invisible à ceux-là mêmes qu'elle vise.
     *
     * `CLUB_MEMBER_REGISTRATION` reste en opt-in, et c'est le vrai critère à
     * l'œuvre : elle se déclenche sur l'activité d'autrui, donc en rafale — un
     * week-end d'ouverture dans un club d'une centaine de membres suffirait à
     * faire désinstaller l'application.
     */
    it("n'active par défaut que ce qui concerne personnellement le destinataire", () => {
      expect(isEnabledByDefault(NotificationType.NEW_COMPETITION)).toBe(true);
      expect(
        isEnabledByDefault(NotificationType.CLUB_MEMBER_REGISTRATION),
      ).toBe(false);
    });
  });

  describe("couverture de l'enum", () => {
    it("décrit chaque valeur de NotificationType", () => {
      // Garantie déjà posée par le typage `Record<NotificationType, …>` ; ce
      // test la rend lisible dans le rapport de tests et couvre le cas d'une
      // entrée ajoutée vide.
      for (const type of Object.values(NotificationType)) {
        expect(NOTIFICATION_CATALOG[type]).toBeDefined();
      }
    });

    it.each(Object.values(NotificationType))(
      "%s porte un libellé et une description en français, non vides",
      (type) => {
        const { label, description } = NOTIFICATION_CATALOG[type];
        expect(label.trim().length).toBeGreaterThan(0);
        expect(description.trim().length).toBeGreaterThan(0);
        // La copie est destinée à l'écran de réglages : pas de nom d'enum qui
        // aurait fuité à la place d'une vraie phrase.
        expect(label).not.toBe(type);
      },
    );
  });

  describe("types réglables", () => {
    it("exclut le diagnostic, déclenché par l'utilisateur lui-même", () => {
      // Le couper rendrait POST /notifications/test menteur : il renverrait
      // `sent: 0`, le symptôme exact qu'il sert à distinguer.
      expect(isConfigurable(NotificationType.DIAGNOSTIC_TEST)).toBe(false);
      expect(CONFIGURABLE_NOTIFICATION_TYPES).not.toContain(
        NotificationType.DIAGNOSTIC_TEST,
      );
    });

    it("keeps the HelloAsso payment type non-configurable while it has no push (#39)", () => {
      // Preferences only filter the push and this type is feed-only: a
      // switch would have no effect.
      expect(isConfigurable(NotificationType.CLUB_PAYMENT_RECEIVED)).toBe(
        false,
      );
      expect(CONFIGURABLE_NOTIFICATION_TYPES).not.toContain(
        NotificationType.CLUB_PAYMENT_RECEIVED,
      );
    });

    it("expose tous les autres types, dans l'ordre de déclaration de l'enum", () => {
      // L'ordre est le contrat d'affichage de l'écran de réglages.
      expect(CONFIGURABLE_NOTIFICATION_TYPES).toEqual([
        NotificationType.REGISTRATION_STATUS,
        NotificationType.COMPETITION_RESULTS,
        NotificationType.NEW_COMPETITION,
        NotificationType.CLUB_MEMBER_REGISTRATION,
        NotificationType.CLUB_PARTNERSHIP,
        NotificationType.TRACK_REPORT,
        NotificationType.LICENSE_RENEWAL_TO_REVIEW,
        NotificationType.TRACK_CORRECTION_DECISION,
        NotificationType.LICENSE_RENEWAL_DECISION,
        NotificationType.FEDERATION_ANNOUNCEMENT,
        NotificationType.CLUB_ANNOUNCEMENT,
        NotificationType.PARTNER_SEARCH,
        NotificationType.PARTNER_SEARCH_TO_REVIEW,
      ]);
    });
  });

  describe("périmètre par rôle", () => {
    /**
     * Chaque périmètre est recopié du `where` du producteur, pas décidé ici :
     * un rôle absent ne peut par construction jamais recevoir la notification.
     */
    const DOCUMENTED_ROLES: Record<NotificationType, UserRole[]> = {
      // Destinataire = registration.userId, aucun filtre de rôle.
      [NotificationType.REGISTRATION_STATUS]: [
        UserRole.LICENSEE,
        UserRole.CLUB,
        UserRole.STAFF,
        UserRole.ADMIN,
      ],
      [NotificationType.COMPETITION_RESULTS]: [
        UserRole.LICENSEE,
        UserRole.CLUB,
        UserRole.STAFF,
        UserRole.ADMIN,
      ],
      // notifyNewCompetition : where { role: LICENSEE }
      [NotificationType.NEW_COMPETITION]: [UserRole.LICENSEE],
      // notifyClubOrganizers : where { role: CLUB }
      [NotificationType.CLUB_MEMBER_REGISTRATION]: [UserRole.CLUB],
      // notifyClubOrganizersForClub : where { role: "CLUB" } ; demandes de
      // couple (#875) : les deux licenciés, withActiveRole(LICENSEE).
      [NotificationType.CLUB_PARTNERSHIP]: [UserRole.LICENSEE, UserRole.CLUB],
      // Organizer club's managers: withActiveRole(CLUB).
      [NotificationType.CLUB_PAYMENT_RECEIVED]: [UserRole.CLUB],
      // reportTrack : where { role: ADMIN }
      [NotificationType.TRACK_REPORT]: [UserRole.ADMIN],
      // notifyToReview : withActiveRole(ADMIN)
      [NotificationType.LICENSE_RENEWAL_TO_REVIEW]: [UserRole.ADMIN],
      // Destinataire = correction.proposedById, aucun filtre de rôle.
      [NotificationType.TRACK_CORRECTION_DECISION]: [
        UserRole.LICENSEE,
        UserRole.CLUB,
        UserRole.STAFF,
        UserRole.ADMIN,
      ],
      // Recipient = the request's userId: any role may renew a licence.
      [NotificationType.LICENSE_RENEWAL_DECISION]: [
        UserRole.LICENSEE,
        UserRole.CLUB,
        UserRole.STAFF,
        UserRole.ADMIN,
      ],
      // Audience chosen by the sender, whatever the role (#648).
      [NotificationType.FEDERATION_ANNOUNCEMENT]: [
        UserRole.LICENSEE,
        UserRole.CLUB,
        UserRole.STAFF,
        UserRole.ADMIN,
      ],
      // ClubAnnouncementsService: withActiveRole(LICENSEE) of the club (#646).
      [NotificationType.CLUB_ANNOUNCEMENT]: [UserRole.LICENSEE],
      // PartnerSearchController: @Roles(LICENSEE), recipients hold a profile (#8).
      [NotificationType.PARTNER_SEARCH]: [UserRole.LICENSEE],
      // adminRecipientsWhere (#8).
      [NotificationType.PARTNER_SEARCH_TO_REVIEW]: [UserRole.ADMIN],
      // Chacun déclenche son propre diagnostic (type non réglable de toute façon).
      [NotificationType.DIAGNOSTIC_TEST]: [
        UserRole.LICENSEE,
        UserRole.CLUB,
        UserRole.STAFF,
        UserRole.ADMIN,
      ],
    };

    it.each(Object.entries(DOCUMENTED_ROLES))(
      "%s s'adresse exactement à %s",
      (type, roles) => {
        expect([
          ...NOTIFICATION_CATALOG[type as NotificationType].roles,
        ]).toEqual(roles);
      },
    );

    it("déclare au moins un rôle pour chaque type", () => {
      // Un type sans destinataire serait un interrupteur que personne ne voit,
      // sur une notification que personne ne reçoit.
      for (const type of Object.values(NotificationType)) {
        expect(NOTIFICATION_CATALOG[type].roles.length).toBeGreaterThan(0);
      }
    });

    it("isApplicableToRoles répond non à un rôle inconnu", () => {
      expect(
        isApplicableToRoles(NotificationType.REGISTRATION_STATUS, [
          "SUPERVISOR",
        ]),
      ).toBe(false);
    });

    it("configurableTypesForRoles conserve l'ordre d'affichage", () => {
      const forLicensee = configurableTypesForRoles([UserRole.LICENSEE]);

      expect(forLicensee).toEqual([
        NotificationType.REGISTRATION_STATUS,
        NotificationType.COMPETITION_RESULTS,
        NotificationType.NEW_COMPETITION,
        NotificationType.CLUB_PARTNERSHIP,
        NotificationType.TRACK_CORRECTION_DECISION,
        NotificationType.LICENSE_RENEWAL_DECISION,
        NotificationType.FEDERATION_ANNOUNCEMENT,
        NotificationType.CLUB_ANNOUNCEMENT,
        NotificationType.PARTNER_SEARCH,
      ]);
      // Sous-suite de l'ordre global, jamais une réorganisation.
      expect(forLicensee).toEqual(
        CONFIGURABLE_NOTIFICATION_TYPES.filter((type) =>
          forLicensee.includes(type),
        ),
      );
    });

    it("offers the switches of every role the account holds", () => {
      const types = configurableTypesForRoles([
        UserRole.LICENSEE,
        UserRole.ADMIN,
      ]);
      expect(types).toEqual(
        expect.arrayContaining([
          ...configurableTypesForRoles([UserRole.LICENSEE]),
          ...configurableTypesForRoles([UserRole.ADMIN]),
        ]),
      );
    });

    it("n'expose jamais un type non réglable, quel que soit le rôle", () => {
      for (const role of Object.values(UserRole)) {
        expect(configurableTypesForRoles([role])).not.toContain(
          NotificationType.DIAGNOSTIC_TEST,
        );
      }
    });

    it("couvre chaque rôle par au moins un interrupteur", () => {
      // Un rôle sans aucun type verrait un écran de réglages vide.
      for (const role of Object.values(UserRole)) {
        expect(configurableTypesForRoles([role]).length).toBeGreaterThan(0);
      }
    });
  });
});
