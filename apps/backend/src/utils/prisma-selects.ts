/**
 * Sélecteurs Prisma réutilisables pour optimiser les requêtes
 * Utilise `select` au lieu de `include` pour limiter les champs récupérés
 */

import { Prisma, TrackCorrectionStatus } from "@prisma/client";

/**
 * Disciplines d'un danseur, avec ses niveaux (`UserDiscipline`, #1024). À
 * joindre à tout select qui lit `category` ou un niveau, puis à lire via
 * `resolveDisciplineProfile` (src/common/competition-level), qui se replie sur
 * les anciennes colonnes et retire ces lignes de la réponse.
 */
export const userDisciplineRowsSelect = {
  disciplines: {
    select: {
      passportLevel: true,
      competitionLevel: true,
      primary: true,
      discipline: { select: { code: true } },
    },
    take: 100,
  },
} as const satisfies Prisma.UserSelect;

/** Niveaux de compétition par discipline (anciennes colonnes, #239). */
export const competitionLevelsPerDisciplineSelect = {
  competitionLevelLatin: true,
  competitionLevelStandard: true,
} as const;

/**
 * Niveaux de compétition d'un utilisateur : un par discipline + l'ancien
 * niveau unique (déprécié, lu en repli seulement si aucun niveau par
 * discipline ; colonne supprimée en phase 2 de #239). À lire via
 * getCompetitionLevelForCategory (src/common/competition-level) et à servir
 * via withDerivedCompetitionLevel.
 */
export const competitionLevelsSelect = {
  ...competitionLevelsPerDisciplineSelect,
  competitionLevel: true,
  ...userDisciplineRowsSelect,
} as const;

/** Niveau et Passeport Danse par discipline : progression du licencié (#6). */
export const careerLevelProfileSelect = {
  ...competitionLevelsPerDisciplineSelect,
  passportLevelLatin: true,
  passportLevelStandard: true,
  ...userDisciplineRowsSelect,
} as const;

/** Reprise des niveaux par discipline depuis l'ancien niveau unique (#239). */
export const userCompetitionLevelBackfillSelect = {
  id: true,
  category: true,
  competitionLevel: true,
} as const;

/** Champs du profil dont dépend l'éligibilité à une épreuve. */
export const userEligibilityProfileSelect = {
  ...competitionLevelsSelect,
  category: true,
  ageGroup: true,
  // Espoir (16–20 on 31 December) is decided on the actual age.
  birthDate: true,
} as const;

/** Membre d'une Solo Team : identité + niveaux (calcul du niveau d'équipe). */
export const soloTeamMemberUserSelect = {
  id: true,
  firstName: true,
  lastName: true,
  ...competitionLevelsSelect,
} as const;

/** Création d'un couple : appartenance au club + données de suggestion (âge, disciplines, niveaux). */
export const partnershipCandidateSelect = {
  clubId: true,
  clubName: true,
  ...userEligibilityProfileSelect,
} as const;

/**
 * Champs minimaux de la compétition pour la logique d'inscription
 * (évite de charger le JSON de layout). `registrationDeadline` sert au
 * contrôle serveur de la date limite (#821).
 */
export const competitionForRegistrationSelect = {
  id: true,
  date: true,
  competitionType: true,
  title: true,
  registrationDeadline: true,
} as const;

/**
 * Inscriptions en attente vues par le club (#753), GET
 * /competitions/club/pending-registrations : le contrat
 * `ClubPendingRegistration` du client, plus `createdAt` (date affichée).
 */
export const clubPendingRegistrationSelect = {
  id: true,
  eventId: true,
  userId: true,
  partnerName: true,
  status: true,
  createdAt: true,
  user: {
    select: {
      id: true,
      firstName: true,
      lastName: true,
      email: true,
      clubName: true,
    },
  },
  event: {
    select: {
      id: true,
      category: true,
      ageGroup: true,
      eventType: true,
      competitionId: true,
    },
  },
} as const;

/**
 * Sélecteur pour les licences de base
 */
export const licenseBaseSelect = {
  id: true,
  userId: true,
  number: true,
  validUntil: true,
  category: true,
  clubName: true,
  qrCodeSignature: true,
  createdAt: true,
  updatedAt: true,
} as const;

/**
 * Champs du profil dont on déduit la ou les disciplines pratiquées par un
 * licencié (`practisedDiscipline`, #552) : discipline déclarée + niveaux par
 * discipline.
 */
export const userDisciplineSelect = {
  category: true,
  competitionLevelLatin: true,
  competitionLevelStandard: true,
  ...userDisciplineRowsSelect,
} as const;

/**
 * Licence + profil de discipline de son titulaire (carte de licence, #552) et
 * sa date de naissance (pass Google Wallet réservé aux majeurs, #165).
 */
export const licenseWithHolderDisciplineSelect = {
  ...licenseBaseSelect,
  user: { select: { ...userDisciplineSelect, birthDate: true } },
} as const;

/**
 * Champs d'une licence nécessaires aux pass Apple et Google Wallet (#162,
 * #165) : contenu du pass, nom et discipline(s) pratiquée(s) du titulaire
 * (#552), et sa date de naissance (Google réservé aux majeurs, jamais écrite
 * sur le pass). Rien d'autre (minimisation).
 */
export const licenseWalletPassSelect = {
  id: true,
  number: true,
  validUntil: true,
  category: true,
  user: {
    select: {
      firstName: true,
      lastName: true,
      birthDate: true,
      ...userDisciplineSelect,
    },
  },
} as const;

/** Holder's age of a licence, before emptying its Google Wallet pass. */
export const googleWalletHolderSelect = {
  id: true,
  user: { select: { birthDate: true } },
} as const;

/**
 * Jours d'une compétition (début, fin éventuelle) : borne l'heure de scan
 * déclarée par un check-in hors ligne rejoué (#24).
 */
export const competitionDaysSelect = {
  date: true,
  endDate: true,
} as const;

/**
 * What a check-in needs to know about the competition: its days (bounds of
 * an offline replay's claimed scan time, #24) and whether the rotating entry
 * QR is mandatory (#668).
 */
export const competitionCheckInPolicySelect = {
  ...competitionDaysSelect,
  requireRotatingQr: true,
} as const;

/**
 * Champs d'une licence nécessaires au lot de QR d'entrée tournants (#24) :
 * ce que le QR porte (id, numéro, nom du titulaire) et jusqu'à quand il peut
 * être émis. Rien d'autre (minimisation).
 */
export const licenseEntryQrSelect = {
  id: true,
  number: true,
  validUntil: true,
  user: { select: { firstName: true, lastName: true } },
} as const;

/**
 * Jeton de téléchargement de pass Wallet (#162) : à qui il appartient,
 * jusqu'à quand il vaut et combien de téléchargements il a déjà servis.
 */
export const walletPassTokenSelect = {
  userId: true,
  expiresAt: true,
  downloadCount: true,
} as const;

/**
 * Sélecteur minimal pour une licence : seul l'identifiant (ex. retour d'une
 * création dont on connaît déjà les champs).
 */
export const licenseIdSelect = {
  id: true,
} as const;

/**
 * Licence lue à l'inscription (#881, #897) : de quoi créer le compte, vérifier
 * qu'elle est libre, valide et jamais libérée par la suppression d'un compte.
 */
export const licenseClaimSelect = {
  id: true,
  number: true,
  validUntil: true,
  category: true,
  clubName: true,
  userId: true,
  releasedAt: true,
} as const;

/** Compte qui prouve sa licence (#987) : son nom, et s'il en a déjà une. */
export const licenseClaimantSelect = {
  firstName: true,
  lastName: true,
  category: true,
  clubId: true,
  clubName: true,
  license: { select: licenseIdSelect },
} as const;

/** « Ma demande » de rattachement (#987), telle que l'app l'affiche. */
export const licenseClaimMineSelect = {
  status: true,
  licenseNumber: true,
  submittedAt: true,
  reviewedAt: true,
  rejectionReason: true,
} as const;

/** Export RGPD (#987) : la demande, sans le fichier ni l'identité du staff. */
export const licenseClaimExportSelect = {
  ...licenseClaimMineSelect,
  numberMatches: true,
  nameMatches: true,
  decidedAutomatically: true,
  createdAt: true,
  updatedAt: true,
} as const;

/** Fichier d'attestation rattaché à une demande (#987), pour l'effacer. */
export const licenseClaimDocumentSelect = {
  id: true,
  documentPath: true,
} as const;

/** Demande au moment de trancher (#987). */
export const licenseClaimDecisionSelect = {
  id: true,
  userId: true,
  status: true,
  licenseNumber: true,
  documentPath: true,
  submittedAt: true,
} as const;

/** Titulaire actuel d'une licence disputée (#987), vu par le staff. */
export const licenseClaimTargetSelect = {
  ...licenseClaimSelect,
  user: { select: { id: true, firstName: true, lastName: true } },
} as const;

/**
 * Licence et compte rattaché : réparation des licences bêta « placeholder »
 * (#555), qui remet aussi à null la discipline recopiée dans le profil.
 */
export const licenseIdHolderSelect = {
  id: true,
  userId: true,
} as const;

/**
 * Licence de recette staging (#887) : titulaire (pour chercher une demande de
 * renouvellement) et fin de validité actuelle (déjà dans l'état visé ?).
 */
export const licenseRecetteStateSelect = {
  id: true,
  userId: true,
  validUntil: true,
} as const;

/**
 * Sélecteur pour l'envoi push : seul le token est nécessaire pour appeler FCM
 * et pour nettoyer les tokens rejetés.
 */
export const deviceTokenPushSelect = {
  token: true,
} as const;

/**
 * Sélecteur pour le plafonnement du nombre d'appareils par utilisateur : on ne
 * lit que l'identifiant des lignes à conserver, jamais le token lui-même.
 */
export const deviceTokenIdSelect = {
  id: true,
} as const;

/**
 * Sélecteur pour l'export RGPD (art. 15/20) : les MÉTADONNÉES de l'appareil,
 * sans la valeur du token.
 *
 * Le token est bien une donnée personnelle (identifiant d'appareil), mais
 * l'exporter en clair créerait un vecteur de fuite : quiconque connaît un token
 * peut le ré-attribuer à son propre compte via `POST /notifications/device-token`
 * (l'upsert est volontairement ré-attributif). La personne concernée apprend
 * donc quels appareils sont enregistrés et depuis quand, pas leur adresse de
 * livraison FCM.
 */
export const deviceTokenExportSelect = {
  platform: true,
  createdAt: true,
  lastSeenAt: true,
} as const;

/**
 * Sélecteur pour la résolution d'une préférence de notification : seul l'état
 * compte, la ligne est déjà identifiée par la contrainte unique (userId, type).
 */
export const notificationPreferenceEnabledSelect = {
  enabled: true,
} as const;

/**
 * Sélecteur pour la lecture du catalogue d'un utilisateur : les choix
 * explicites qu'il a enregistrés, que l'API complète par les défauts du
 * catalogue pour les types restants.
 */
export const notificationPreferenceStateSelect = {
  type: true,
  enabled: true,
} as const;

/**
 * Sélecteur pour l'export RGPD (art. 15/20) des préférences de notification :
 * le choix de l'utilisateur et sa date, sans identifiant technique.
 */
export const notificationPreferenceExportSelect = {
  type: true,
  enabled: true,
  updatedAt: true,
} as const;

/**
 * Sélecteur pour la purge des documents de renouvellement de licence à la
 * suppression de compte (RGPD art. 17) : la référence du fichier (nom de
 * blob, ou chemin disque historique), plus l'id et le type pour tracer la
 * suppression des certificats médicaux (#63). Jamais `ocrData`.
 */
export const licenseRenewalDocumentFileSelect = {
  id: true,
  type: true,
  filePath: true,
} as const;

/**
 * Suppression de compte (RGPD art. 17, #382) : résultats de compétition à
 * anonymiser. `details` est lu pour n'en garder que les clés non
 * identifiantes ; la compétition sert à invalider le cache des résultats.
 */
export const resultAnonymizationSelect = {
  id: true,
  details: true,
  event: { select: { competitionId: true } },
} as const;

/**
 * Suppression de compte (#395) : résultat de couple rattaché au PARTENAIRE
 * dont le libellé nomme la personne supprimée. `userId` (celui du
 * partenaire) garde la réécriture : une ligne réattribuée ou supprimée entre
 * la lecture et la transaction n'est pas touchée et ne fait pas échouer la
 * suppression.
 */
export const partnerCoupleResultSelect = {
  ...resultAnonymizationSelect,
  userId: true,
} as const;

/**
 * Ligne de résultat publiée par `GET /competitions/:id/results` (endpoint
 * public, sans authentification). Minimisation (RGPD art. 5.1.c, #413) :
 * jamais `userId` (identifiant interne du compte du couple), ni `createdAt`.
 * Seuls les champs que l'écran des résultats affiche.
 */
export const publicResultSelect = {
  id: true,
  eventId: true,
  round: true,
  ranking: true,
  details: true,
} as const;

/**
 * Import de résultats (#652) : ligne déjà importée, relue pour être mise à
 * jour. `userId` dit si elle a été anonymisée (suppression de compte) ;
 * `details` si un libellé a été expurgé (« Partenaire supprimé »).
 */
export const resultImportExistingSelect = {
  id: true,
  eventId: true,
  round: true,
  importKey: true,
  userId: true,
  partnerUserId: true,
  ranking: true,
  details: true,
} as const;

/**
 * Import de résultats (#652) : ligne anonymisée d'une épreuve, comparée par
 * tour normalisé + rang pour ne jamais recréer un couple effacé avec son nom.
 */
export const resultTombstoneSelect = {
  eventId: true,
  round: true,
  ranking: true,
} as const;

/**
 * Import de résultats (#690) : épreuve d'une compétition avec ce qui forme
 * son nom (« Latines Adultes Avancé »), pour relier une ligne par le nom de
 * l'épreuve au lieu de son identifiant.
 */
export const eventResultImportLabelSelect = {
  id: true,
  category: true,
  ageGroup: true,
  level: true,
} as const;

/**
 * Import d'un export TopTurnier (#786) : de quoi faire correspondre une
 * épreuve TopTurnier (« OC, Sen.I/II Standard ») à une épreuve du programme.
 */
export const eventTopTurnierMatchSelect = {
  id: true,
  category: true,
  ageGroup: true,
  ageGroups: true,
  eventType: true,
  level: true,
  eventKind: true,
} as const;

/**
 * Suppression des résultats importés d'une épreuve (#690) : `userId` et
 * `details` disent si la ligne porte un effacement RGPD (gardée).
 */
export const resultUndoSelect = {
  id: true,
  userId: true,
  details: true,
} as const;

/** Numéro de licence seul (licences retirées, licences d'un compte supprimé). */
export const licenseNumberSelect = {
  number: true,
} as const;

/**
 * Empreinte d'une licence de compte supprimé (#652) et date du dernier
 * effacement : seul un classement postérieur peut rattacher le numéro à un
 * nouveau titulaire (#899).
 */
export const erasedResultIdentitySelect = {
  fingerprint: true,
  createdAt: true,
} as const;

/**
 * Suppression de compte (#652) : licence du compte, avec les numéros qu'elle
 * a portés avant un changement, pour en garder l'empreinte.
 */
export const licenseNumbersOfUserSelect = {
  id: true,
  number: true,
} as const;

/**
 * Import de résultats (#652) : licence → compte, pour rattacher un couple,
 * avec la date de création du compte (levée d'un effacement, #899).
 */
export const licenseNumberUserSelect = {
  number: true,
  userId: true,
  user: { select: { createdAt: true } },
} as const;

/** Import de résultats (#652) : inscription retrouvée par épreuve + dossard. */
/**
 * Import de résultats par un club (#690) : comptes inscrits (titulaire ou
 * partenaire) à la compétition, seuls rattachables par numéro de licence.
 */
export const registrationMembersSelect = {
  userId: true,
  partnerUserId: true,
} as const;

export const registrationBibUserSelect = {
  eventId: true,
  bibNumber: true,
  userId: true,
  partnerUserId: true,
} as const;

/** Compétition reliée à l'extranet d'essai (#1346) : identifiant, programme. */
export const federationCompetitionSelect = {
  id: true,
  ffdId: true,
  eventsDescription: true,
} as const;

/** Inscription rapprochée de celles de l'extranet d'essai (#1346). */
export const federationRegistrationSelect = {
  id: true,
  eventId: true,
  userId: true,
  partnerUserId: true,
  status: true,
  bibNumber: true,
  createdAt: true,
} as const;

/** « Résultats disponibles » (#652) : titre et réservation de l'envoi. */
export const competitionResultsNotificationSelect = {
  id: true,
  title: true,
  resultsNotifiedAt: true,
} as const;

/** Titulaire d'un résultat (destinataires de « Résultats disponibles », #652). */
export const resultOwnerSelect = {
  userId: true,
  partnerUserId: true,
} as const;

/** Épreuves d'une compétition avec leurs résultats publics, classés. */
export const competitionPublicResultsSelect = {
  id: true,
  events: {
    select: {
      id: true,
      category: true,
      ageGroup: true,
      ageGroups: true,
      level: true,
      eventType: true,
      eventKind: true,
      results: {
        select: publicResultSelect,
        orderBy: { ranking: "asc" },
      },
    },
  },
} as const;

/**
 * Document de renouvellement tel que l'API le renvoie (#224). `ocrData` est lu
 * pour le résumé affiché dans l'app, mais ne sort JAMAIS tel quel : il passe
 * par `toRenewalDocumentResponse`, qui ne garde que les champs utiles (jamais
 * `rawText`, texte brut du certificat médical). `purgeDueAt` reste interne.
 */
export const licenseRenewalDocumentResponseSelect = {
  id: true,
  requestId: true,
  type: true,
  filePath: true,
  ocrData: true,
  createdAt: true,
} as const;

/**
 * Demande de renouvellement telle que l'API la renvoie, documents compris.
 * Les documents ne sont pas bornés par `take` : un remplacement supprime
 * l'ancien document du même type, il y en a donc au plus un par type (2).
 */
export const licenseRenewalRequestResponseSelect = {
  id: true,
  userId: true,
  status: true,
  createdAt: true,
  updatedAt: true,
  // Decision shown to the licensee (#268); who decided stays internal.
  submittedAt: true,
  rejectionReason: true,
  reviewComment: true,
  documents: { select: licenseRenewalDocumentResponseSelect },
} as const;

/**
 * Export RGPD (art. 15/20) d'un document de renouvellement : type, date de
 * dépôt et données lues. `ocrData` est lu pour être filtré par
 * `pickRenewalOcrData` (liste blanche, jamais `rawText`) avant de sortir. La
 * référence de stockage (`filePath`) et l'échéance de purge restent internes.
 */
export const licenseRenewalDocumentExportSelect = {
  // Not exported: names the document in the health-data access journal (#63).
  id: true,
  type: true,
  ocrData: true,
  createdAt: true,
} as const;

/**
 * Export RGPD (art. 15/20) des demandes de renouvellement de licence. Comme
 * pour la réponse API, les documents ne sont pas bornés : au plus un par type.
 */
export const licenseRenewalRequestExportSelect = {
  status: true,
  createdAt: true,
  updatedAt: true,
  // Modération humaine (#266) : dates et motif de la décision, commentaire de
  // l'administrateur. Jamais son identité (comme pour les corrections).
  submittedAt: true,
  reviewedAt: true,
  rejectionReason: true,
  reviewComment: true,
  documents: {
    select: licenseRenewalDocumentExportSelect,
    orderBy: { createdAt: "asc" },
  },
} as const;

/** Export RGPD : appartenance aux équipes solo du club (nom, niveau, date). */
export const soloTeamMembershipExportSelect = {
  createdAt: true,
  team: { select: { name: true, level: true } },
} as const;

/**
 * Export RGPD : réservations de places. La référence de paiement externe
 * (HelloAsso) et l'identifiant de l'emplacement dans le plan restent internes.
 */
export const seatBookingExportSelect = {
  seatLabel: true,
  status: true,
  cancelReason: true, // why a seat was released (refund / dispute, #403)
  createdAt: true,
  competition: { select: { title: true, date: true } },
} as const;

/**
 * HelloAsso payment notification (#39): what the organizer club is told about
 * a confirmed booking, and that club (`organizerClubId`, #408). Never the payer's identity nor the external payment
 * reference.
 */
export const seatBookingPaymentNotificationSelect = {
  id: true,
  seatLabel: true,
  competition: {
    select: { id: true, title: true, organizerClubId: true },
  },
} as const;

/** A club's identity and status, to address its managers. */
export const clubRecipientSelect = {
  id: true,
  name: true,
  disabledAt: true,
} as const;

/**
 * Checkout HelloAsso (#381) : le plan de salle porte le tarif de chaque
 * élément (`priceCents`). Le montant est lu ici, jamais dans la requête.
 */
export const competitionSeatPricingSelect = {
  id: true,
  layout: true,
} as const;

/**
 * Webhook HelloAsso (#381) : champs d'une réservation nécessaires pour
 * vérifier qu'une commande payée lui correspond bien.
 */
export const seatBookingPaymentCheckSelect = {
  id: true,
  competitionId: true,
  status: true,
  paymentId: true,
  expectedAmountCents: true,
  expiresAt: true,
  // Earlier checkout intents of a resumed payment, still payable (#428)
  supersededPaymentIds: true,
  refundOwedPaymentIds: true,
} as const;

/**
 * Checkout (#428) : réservation en attente d'un utilisateur, reprise par un
 * nouveau checkout sur la même place. `checkoutRedirectUrl` n'est rendu qu'à
 * son propriétaire.
 */
export const seatBookingHoldSelect = {
  id: true,
  seatIndex: true,
  expiresAt: true,
  createdAt: true,
  expectedAmountCents: true,
  paymentId: true,
  checkoutRedirectUrl: true,
  checkoutCreatedAt: true,
  supersededPaymentIds: true,
} as const;

/** Checkout (#428) : place occupée par une réservation active. */
export const seatBookingSeatIndexSelect = { seatIndex: true } as const;

/** Checkout (#455) : place et échéance d'une réservation laissée expirer (délai avant de la reprendre). */
export const seatBookingLapseSelect = {
  seatIndex: true,
  expiresAt: true,
} as const;

/** Checkout (#428) : créneau de réservation en attente (plafond de 4). */
export const seatBookingPendingSlotSelect = { pendingSlot: true } as const;

/**
 * Alerte « remboursement à faire » (#428) : de quoi retrouver le paiement
 * dans HelloAsso, sans donnée personnelle du payeur.
 */
export const seatBookingRefundAlertSelect = {
  id: true,
  seatIndex: true, // never the free-text seatLabel, typed by the buyer
  expectedAmountCents: true,
  competition: {
    select: { id: true, title: true, organizerClubId: true },
  },
} as const;

/**
 * Occupation du plan de salle (#454) : état d'une place réservée. `userId`
 * sert seulement à signaler les places de l'appelant ; il n'est jamais rendu.
 */
export const seatBookingOccupancySelect = {
  itemId: true,
  seatIndex: true,
  status: true,
  userId: true,
} as const;

/**
 * Export RGPD (#251) : contexte d'une épreuve (spécialité, classe d'âge,
 * niveau, type, compétition). Aucune donnée de personne.
 */
export const exportEventContextSelect = {
  category: true,
  ageGroup: true,
  level: true,
  eventType: true,
  competition: { select: { title: true, date: true } },
} as const;

/**
 * Export RGPD (#251) : résultats de compétition. `details` est lu pour n'en
 * extraire que `totalParticipants` (cf. UsersService.exportMyData) : son
 * libellé `participant` nomme le couple, donc aussi le partenaire (tiers).
 */
export const resultExportSelect = {
  round: true,
  ranking: true,
  details: true,
  createdAt: true,
  event: { select: exportEventContextSelect },
} as const;

/**
 * Export RGPD (#251) : inscriptions où l'utilisateur est le PARTENAIRE.
 * Contexte de l'épreuve uniquement : ni l'identité du licencié qui a inscrit
 * le couple (userId, user), ni le règlement de son inscription (feePaid).
 */
export const partnerRegistrationExportSelect = {
  status: true,
  bibNumber: true,
  coupleAgeGroup: true,
  createdAt: true,
  event: { select: exportEventContextSelect },
} as const;

/**
 * Export RGPD (#251) : musiques proposées par l'utilisateur. Le drapeau
 * `blacklisted` est lu pour masquer le nom d'une piste retirée
 * (publicTrackName), comme pour les propositions de correction.
 */
export const submittedTrackExportSelect = {
  title: true,
  artist: true,
  blacklisted: true,
  status: true,
  createdAt: true,
} as const;

/**
 * Export RGPD (#251) : signalements envoyés depuis l'app (message, appareil,
 * date). La pile d'erreur, purement technique, reste interne.
 */
export const bugReportExportSelect = {
  message: true,
  deviceInfo: true,
  createdAt: true,
} as const;

/**
 * Export RGPD (#251) : sessions « se connecter en tant que » ciblant
 * l'utilisateur. Date, motif et RÔLE de l'auteur seulement : ni son
 * identifiant (actorId) ni son adresse IP, données d'un tiers.
 */
export const impersonationLogExportSelect = {
  actorRole: true,
  reason: true,
  startedAt: true,
  endedAt: true,
  // Writes made during the session (#761), in order. Bounded above the real
  // maximum (15 minutes × 100 requests/min under the global throttler).
  actions: {
    select: {
      method: true,
      route: true,
      statusCode: true,
      at: true,
    },
    orderBy: { at: "asc" },
    take: 2000,
  },
  // Total count, so a truncated list shows in the export.
  _count: { select: { actions: true } },
} as const;

/**
 * Accès support (#733) : ce que `JwtStrategy` relit de la ligne du journal
 * désignée par le jeton d'impersonation, à chaque requête de la session.
 */
export const impersonationLogSessionSelect = {
  actorId: true,
  targetUserId: true,
  startedAt: true,
  endedAt: true,
} as const;

/**
 * Rétention du journal des accès support (#731) : ce que la troncature de
 * l'adresse IP de l'intervenant relit, rien d'autre.
 */
export const impersonationLogIpSelect = {
  id: true,
  ip: true,
} as const;

/**
 * Export RGPD (#251) : sessions de connexion (refresh tokens) en
 * MÉTADONNÉES. Jamais le hash du token (`token`), secret d'authentification.
 */
export const refreshTokenExportSelect = {
  createdAt: true,
  expiresAt: true,
  revoked: true,
  revokedAt: true,
} as const;

/**
 * Dépôt d'un document : statut de la demande + fichiers déjà déposés (l'id
 * trace la suppression d'un certificat médical remplacé, #63).
 */
export const licenseRenewalUploadTargetSelect = {
  status: true,
  documents: { select: { id: true, type: true, filePath: true } },
} as const;

/**
 * Soumission : statut + types des documents déposés. Les données OCR n'y sont
 * pas lues : elles ne sont que des indices pour l'administrateur (#271).
 */
export const licenseRenewalSubmitTargetSelect = {
  status: true,
  documents: { select: { type: true } },
} as const;

/** Fin de validité de la licence d'un utilisateur (renouvellement inutile, #250). */
export const userLicenseValidUntilSelect = {
  license: { select: { validUntil: true } },
} as const;

/** Club identity only (id + name). */
export const clubIdNameSelect = { id: true, name: true } as const;

/** Approbation : de quoi renouveler la licence, sans le reste du profil. */
export const licenseRenewalApprovalTargetSelect = {
  status: true,
  userId: true,
  documents: { select: { type: true, ocrData: true } },
  user: {
    select: {
      // Category and club of a licence created by the approval come from the
      // holder's real profile, never invented (#282).
      ...userDisciplineSelect,
      clubName: true,
      club: { select: clubIdNameSelect },
      // `id`: the number a renewal replaces is retired against it (#466).
      license: { select: { id: true, number: true, validUntil: true } },
    },
  },
} as const;

/**
 * Purge de rétention (#62) : documents échus. `requestId` sert à effacer, avec
 * le document, le commentaire de l'administrateur sur la demande (#266).
 */
export const healthDataPurgeDueSelect = {
  id: true,
  filePath: true,
  requestId: true,
  // Whose certificate is purged, for the health-data access journal (#63).
  request: { select: { userId: true } },
} as const;

/** Sélecteur minimal : identifiant seul (destinataires d'une notification…). */
export const idOnlySelect = {
  id: true,
} as const;

/**
 * Compte visé par « mot de passe oublié » (#465) : l'adresse enregistrée (seule
 * destinataire du lien) et le drapeau du compte de review, jamais réinitialisé.
 */
export const passwordResetTargetSelect = {
  id: true,
  email: true,
  isStoreReview: true,
} as const;

/**
 * Sélecteur pour l'affichage du nom d'un utilisateur (auteur, relecteur…) :
 * identifiant et nom, jamais l'e-mail.
 */
export const userNameSelect = {
  id: true,
  firstName: true,
  lastName: true,
} as const;

/**
 * Remboursements dus d'un club organisateur (#516) : de quoi retrouver les
 * paiements dans HelloAsso (intentions de paiement) et savoir qui rembourser.
 * Nom du danseur seulement (ni e-mail ni téléphone), jamais le `seatLabel`
 * libre saisi par l'acheteur.
 */
export const seatBookingRefundDueSelect = {
  id: true,
  seatIndex: true,
  expectedAmountCents: true,
  refundOwedPaymentIds: true,
  refundOwedAt: true,
  competition: { select: { id: true, title: true, date: true } },
  user: { select: userNameSelect },
} as const;

/**
 * Remboursements dus vus par l'administrateur (#627), tous clubs confondus :
 * les mêmes champs que pour le club, plus le club organisateur (relié, ou son
 * libellé de repli) de la compétition.
 */
export const adminSeatBookingRefundDueSelect = {
  ...seatBookingRefundDueSelect,
  competition: {
    select: {
      id: true,
      title: true,
      date: true,
      organizer: true,
      organizerClub: { select: { id: true, name: true } },
    },
  },
} as const;

/**
 * Licence résolue au check-in par QR : son id (comparé à celui que porte un QR
 * signé v2, #466) et le nom de son titulaire.
 */
export const checkInLicenseSelect = {
  id: true,
  user: { select: userNameSelect },
} as const;

/** Entrance list kept by a scanner (#1365): paid or not, and the licence id. */
export const checkInListRegistrationSelect = {
  feePaid: true,
  user: { select: { license: { select: idOnlySelect } } },
} as const;

/** Existence d'un numéro de licence retiré (clé primaire seule, #466). */
export const retiredLicenseNumberSelect = {
  number: true,
} as const;

/** Licence telle que la file de modération l'affiche : numéro et validité. */
export const licenseNumberValiditySelect = {
  number: true,
  validUntil: true,
} as const;

/**
 * File de modération des renouvellements (#266) : une ligne par demande. Les
 * documents ne sont décrits que par leur type et leur date — ni fichier, ni
 * référence de stockage, ni données lues. Au plus un document par type (2),
 * d'où l'absence de `take`.
 */
export const licenseRenewalAdminListSelect = {
  id: true,
  status: true,
  createdAt: true,
  submittedAt: true,
  reviewedAt: true,
  user: {
    select: {
      id: true,
      firstName: true,
      lastName: true,
      license: { select: licenseNumberValiditySelect },
    },
  },
  reviewedBy: { select: userNameSelect },
  documents: {
    select: { id: true, type: true, createdAt: true },
    orderBy: { type: "asc" },
  },
} as const;

/**
 * Détail d'une demande pour la modération : la ligne de la file, plus le
 * commentaire et les données lues par l'OCR (indices, filtrés par
 * `pickRenewalOcrData` et montrés seulement tant que la demande est PENDING).
 */
export const licenseRenewalAdminDetailSelect = {
  ...licenseRenewalAdminListSelect,
  userId: true,
  // Pas dans la file (non tracée) : MEDICAL_RESTRICTION est une donnée de
  // santé. Le détail, lui, est tracé (LICENSE_RENEWAL_VIEW).
  rejectionReason: true,
  reviewComment: true,
  documents: {
    select: { id: true, type: true, createdAt: true, ocrData: true },
    orderBy: { type: "asc" },
  },
} as const;

/** File des preuves de licence (#987) : jamais le nom du fichier. */
export const licenseClaimAdminListSelect = {
  id: true,
  status: true,
  licenseNumber: true,
  numberMatches: true,
  nameMatches: true,
  submittedAt: true,
  reviewedAt: true,
  decidedAutomatically: true,
  rejectionReason: true,
  user: { select: userNameSelect },
  reviewedBy: { select: userNameSelect },
} as const;

/** Détail d'une preuve : la ligne de la file et la présence du fichier. */
export const licenseClaimAdminDetailSelect = {
  ...licenseClaimAdminListSelect,
  documentPath: true,
} as const;

/** Historique des demandes d'un utilisateur : statuts et dates uniquement. */
export const licenseRenewalHistorySelect = {
  id: true,
  status: true,
  createdAt: true,
  submittedAt: true,
  reviewedAt: true,
} as const;

/**
 * Fichier d'un document à servir à l'administrateur, l'état de sa demande et
 * son titulaire (journal des accès aux données de santé, #63).
 */
export const licenseRenewalDocumentFileTargetSelect = {
  type: true,
  filePath: true,
  request: { select: { status: true, userId: true } },
} as const;

/**
 * Moderation decision: does the request exist, in which state, and whose is
 * it (the owner is notified of the decision, #269).
 */
export const licenseRenewalStatusOwnerSelect = {
  status: true,
  userId: true,
} as const;

/**
 * Valeurs ACTUELLES d'une piste, affichées à côté d'une proposition de
 * correction pour que l'administrateur voie le diff avant de trancher.
 */
export const trackCorrectionTrackSnapshotSelect = {
  id: true,
  title: true,
  artist: true,
  style: true,
  bpm: true,
  // Tempo brut détecté : sert à calculer le MPM qui résultera d'une
  // validation (changement de danse seul → MPM recalculé). Non renvoyé tel quel.
  rawBpm: true,
  clashTimecodes: true,
  blacklisted: true,
  // Audio file, for the back-office player (`/uploads/<filename>`).
  filename: true,
} as const;

/**
 * Piste visée par une NOUVELLE proposition : de quoi refuser une piste
 * blacklistée et ne garder que les valeurs qui diffèrent réellement.
 */
export const trackCorrectionTargetSelect = {
  title: true,
  artist: true,
  style: true,
  bpm: true,
  clashTimecodes: true,
  blacklisted: true,
} as const;

/** Champs propres à une proposition de correction (sans relation). */
export const trackCorrectionBaseSelect = {
  id: true,
  trackId: true,
  reason: true,
  proposedTitle: true,
  proposedArtist: true,
  proposedStyle: true,
  proposedBpm: true,
  proposesClashes: true,
  proposedClashTimecodes: true,
  message: true,
  status: true,
  reviewComment: true,
  reviewedAt: true,
  createdAt: true,
} as const;

/**
 * File de modération (ADMIN) : la proposition, les valeurs courantes de la
 * piste et le nom de l'auteur et du relecteur.
 */
export const trackCorrectionAdminSelect = {
  ...trackCorrectionBaseSelect,
  track: { select: trackCorrectionTrackSnapshotSelect },
  proposedBy: { select: userNameSelect },
  reviewedBy: { select: userNameSelect },
} as const;

/**
 * « Mes propositions » : la proposition et de quoi nommer la piste. Le
 * drapeau `blacklisted` sert à masquer le nom d'une piste retirée côté
 * non-admin (publicTrackName) — ne jamais renvoyer `title`/`artist` bruts.
 */
export const trackCorrectionMineSelect = {
  ...trackCorrectionBaseSelect,
  track: {
    select: {
      id: true,
      title: true,
      artist: true,
      blacklisted: true,
    },
  },
} as const;

/**
 * Décision d'un administrateur : l'état (garde contre la double décision),
 * les valeurs proposées à appliquer, l'auteur à notifier et le titre de la
 * piste pour le message.
 */
export const trackCorrectionDecisionSelect = {
  id: true,
  trackId: true,
  // DELETE (#446) is approved by hiding the track, not by a patch.
  reason: true,
  status: true,
  proposedById: true,
  proposedTitle: true,
  proposedArtist: true,
  proposedStyle: true,
  proposedBpm: true,
  proposesClashes: true,
  proposedClashTimecodes: true,
  track: {
    select: { title: true, artist: true, blacklisted: true },
  },
} as const;

/**
 * Track fields an approved correction may change, read just before and just
 * after the update inside the decision transaction: the audit row then holds
 * what was really applied (MPM recalculated on a dance change, sorted clashes).
 * `blacklisted` is what an approved deletion request (#446) changes; only the
 * fields that differ are logged, so it stays out of the other approvals.
 */
export const trackCorrectionAuditTrackSelect = {
  title: true,
  artist: true,
  style: true,
  bpm: true,
  clashTimecodes: true,
  blacklisted: true,
} as const;

/**
 * The other pending proposals of a track removed from the library by an
 * approved deletion request (#446): rejected in the same transaction, then
 * their authors are told.
 */
export const trackCorrectionSupersededSelect = {
  id: true,
  proposedById: true,
} as const;

/**
 * Track fields of a TRACK_UPDATE audit row: read by the write guard and
 * returned by the update itself, inside the same transaction.
 */
export const trackAuditSelect = {
  title: true,
  artist: true,
  style: true,
  bpm: true,
  blacklisted: true,
  clashTimecodes: true,
  status: true,
} as const;

/** Guard read of TracksService.updateTrack: owner, raw tempo, audited fields. */
export const trackUpdateTargetSelect = {
  submittedById: true,
  rawBpm: true,
  ...trackAuditSelect,
} as const;

/** What a track deletion audits (metadata only) and which files it removes. */
export const trackDeletionSelect = {
  title: true,
  artist: true,
  sourceKey: true,
  filename: true,
  artwork: true,
} as const;

/** Back-office catalogue: every field of AdminTrackDto, plus the pending corrections. */
export const adminTrackSelect = {
  id: true,
  title: true,
  artist: true,
  style: true,
  bpm: true,
  rawBpm: true,
  clashTimecodes: true,
  blacklisted: true,
  status: true,
  sourceKey: true,
  filename: true,
  artwork: true,
  createdAt: true,
  _count: {
    select: {
      corrections: { where: { status: TrackCorrectionStatus.PENDING } },
    },
  },
} as const;

/** Duplicate lookup of the import: a hit by content hash or by source key. */
export const trackDuplicateSelect = {
  id: true,
  sourceKey: true,
  contentHash: true,
} as const;

/**
 * Export RGPD (art. 15/20) des propositions de correction : le contenu soumis
 * par l'utilisateur et la décision, sans l'identité de l'administrateur
 * (donnée d'un tiers). Le drapeau `blacklisted` est lu pour que l'export
 * masque le nom d'une piste retirée (publicTrackName) : sans lui, proposer une
 * correction puis exporter ses données révélerait la piste.
 */
export const trackCorrectionExportSelect = {
  reason: true,
  proposedTitle: true,
  proposedArtist: true,
  proposedStyle: true,
  proposedBpm: true,
  proposesClashes: true,
  proposedClashTimecodes: true,
  message: true,
  status: true,
  reviewComment: true,
  reviewedAt: true,
  createdAt: true,
  track: {
    select: { title: true, artist: true, blacklisted: true },
  },
} as const;

/** Audit rows looked up only to know which targets they concern. */
export const auditTargetIdSelect = { targetId: true } as const;

/** Back-office: one audit row with its author's name. */
export const adminAuditLogSelect = {
  id: true,
  action: true,
  targetType: true,
  targetId: true,
  before: true,
  after: true,
  createdAt: true,
  actor: { select: userNameSelect },
} as const;

/** An announcement of the back-office history (#648). */
export const announcementSelect = {
  id: true,
  title: true,
  body: true,
  disciplineLabel: true,
  clubName: true,
  committeeName: true,
  competitionTitle: true,
  recipientCount: true,
  pushCount: true,
  createdAt: true,
  sentBy: { select: userNameSelect },
} as const;

/**
 * Journal des accès aux données de santé (#63) : identifiants seulement, aucun
 * nom joint.
 */
export const healthDataAccessLogSelect = {
  id: true,
  subjectUserId: true,
  actorUserId: true,
  actorRole: true,
  action: true,
  resourceType: true,
  resourceId: true,
  route: true,
  createdAt: true,
} as const;

/**
 * Export RGPD (#732) : accès aux données de santé de l'utilisateur (lignes dont
 * il est la personne concernée). Qualité de l'auteur, nature, ressource, point
 * d'entrée et date — jamais l'identifiant de l'auteur (`actorUserId`, donnée
 * d'un tiers, même règle que les accès support) ni les UUID internes (`id`,
 * `resourceId`), sans valeur pour la personne.
 */
export const healthDataAccessLogExportSelect = {
  actorRole: true,
  action: true,
  resourceType: true,
  route: true,
  createdAt: true,
} as const;

/** Back-office: club options for selects (id + name only). */
export const adminClubOptionSelect = { id: true, name: true } as const;

/** Back-office users table. Never select password. */
export const adminUserListSelect = {
  id: true,
  email: true,
  firstName: true,
  lastName: true,
  role: true,
  extraRoles: true,
  clubId: true,
  clubName: true,
  category: true,
  ageGroup: true,
  createdAt: true,
  lastLoginAt: true,
  disabledAt: true,
  isStoreReview: true,
  license: { select: { number: true, validUntil: true } },
} as const;

/** Back-office search field (#1423): enough to tell two people apart. */
export const adminSearchUserSelect = {
  id: true,
  firstName: true,
  lastName: true,
  email: true,
  clubName: true,
  disabledAt: true,
  license: { select: { number: true } },
} as const;

/** Back-office search field (#1423). */
export const adminSearchClubSelect = {
  id: true,
  name: true,
  disabledAt: true,
} as const;

/** Back-office search field (#1423). */
export const adminSearchCompetitionSelect = {
  id: true,
  title: true,
  date: true,
  endDate: true,
  city: true,
} as const;

/** Back-office user page. Never select password. */
export const adminUserDetailSelect = {
  ...adminUserListSelect,
  birthDate: true,
  nationalRanking: true,
  passportLevelLatin: true,
  passportLevelStandard: true,
  ...competitionLevelsSelect,
  wdsfMin: true,
  wdsfExpiresOn: true,
  lastLoginAt: true,
  updatedAt: true,
  // Why a CLUB account may be blocked although the account itself is active.
  club: { select: { disabledAt: true } },
} as const;

/** Back-office status toggle: current state + store-review protection. */
export const adminUserStatusSelect = {
  id: true,
  disabledAt: true,
  isStoreReview: true,
} as const;

/**
 * Back-office: the editable fields of a user, for the audit diff. Reads the
 * legacy columns on purpose: they are what the update writes (dual write).
 */
export const adminUserEditableSelect = {
  id: true,
  firstName: true,
  lastName: true,
  clubId: true,
  clubName: true,
  category: true,
  ageGroup: true,
  passportLevelLatin: true,
  passportLevelStandard: true,
  ...competitionLevelsPerDisciplineSelect,
  nationalRanking: true,
  role: true,
  extraRoles: true,
} as const;

/**
 * Back-office change of the login email / licence number (#448): current
 * values for the audit diff, the name for the notice to the old address, the
 * store-review flag (its email is the one Apple / Google log in with).
 */
export const adminUserIdentifiersSelect = {
  id: true,
  email: true,
  firstName: true,
  isStoreReview: true,
  license: { select: { id: true, number: true } },
} as const;

/** Admin invitation resend: who to mail and whether they ever logged in. */
export const adminInvitationTargetSelect = {
  id: true,
  email: true,
  firstName: true,
  role: true,
  // An extra ADMIN role blocks the invitation too (hasRole).
  extraRoles: true,
  lastLoginAt: true,
  disabledAt: true,
  // A CLUB account of a disabled club cannot log in: no invitation either.
  club: { select: { disabledAt: true } },
} as const;

/**
 * Account status, read at login, at refresh and on every authenticated
 * request (JwtStrategy). Indexed lookup by primary key, four columns.
 * `isStoreReview` rides along so the store-review simulated-write mode costs
 * no extra query (StoreReviewInterceptor).
 */
export const accountStatusSelect = {
  role: true,
  extraRoles: true,
  disabledAt: true,
  isStoreReview: true,
  club: { select: { disabledAt: true } },
} as const;

/** Password hash re-read under the user lock at login (#886). Never returned. */
export const passwordOnlySelect = { password: true } as const;

/** Password-reset stamp (#886). */
export const tokensValidAfterSelect = { tokensValidAfter: true } as const;

/** Status plus reset stamp, re-read under the user lock at rotation (#884, #886). */
export const rotationStatusSelect = {
  ...accountStatusSelect,
  ...tokensValidAfterSelect,
} as const;

/**
 * Refresh-token rotation (#884): the token's own state and, for the response
 * and the status check, its user. The status is read again under the user
 * row lock before rotating (accountStatusSelect).
 */
export const refreshTokenRotationSelect = {
  id: true,
  userId: true,
  familyId: true,
  lineageId: true,
  revoked: true,
  revokedAt: true,
  expiresAt: true,
  createdAt: true,
  user: {
    select: {
      ...accountStatusSelect,
      id: true,
      email: true,
      firstName: true,
      lastName: true,
      clubId: true,
      clubName: true,
      category: true,
      ageGroup: true,
      passportLevelLatin: true,
      passportLevelStandard: true,
      ...userDisciplineRowsSelect,
      license: { select: licenseNumberSelect },
    },
  },
} as const;

/**
 * Logout (#947): what identifies a refresh token's family — the owner (for
 * the user row lock) and the family id (`familyId ?? id`), plus `revokedAt`
 * to trace a logout made with a long-revoked token (#980).
 */
export const refreshTokenFamilySelect = {
  id: true,
  userId: true,
  familyId: true,
  revokedAt: true,
} as const;

/** Android restore key (#1557): what checking a signature needs. */
export const restoreKeyVerificationSelect = {
  id: true,
  credentialId: true,
  publicKey: true,
  userId: true,
  familyId: true,
} as const;

/** Account of a restored session (#1557): status and login response. */
export const sessionUserSelect = {
  ...refreshTokenRotationSelect.user.select,
  tokensValidAfter: true,
} as const;

/** RGPD export (#251): dates only, never the key nor its identifier. */
export const restoreKeyExportSelect = {
  createdAt: true,
  lastUsedAt: true,
} as const;

/** Back-office deletion: what the confirmation and the audit row need. */
export const adminUserDeletionTargetSelect = {
  id: true,
  email: true,
  role: true,
  isStoreReview: true,
} as const;

/**
 * Inactive-account purge (#991): what the warning e-mail needs (address,
 * first name) and the dates its deletion date is computed from.
 */
export const inactiveAccountWarningSelect = {
  id: true,
  email: true,
  firstName: true,
  createdAt: true,
  lastLoginAt: true,
} as const;

/** Back-office clubs table. Never select HelloAsso credentials. */
export const adminClubListSelect = {
  id: true,
  name: true,
  committee: { select: { id: true, name: true } },
  registrationMode: true,
  paymentProvider: true,
  disabledAt: true,
  isStoreReview: true,
  createdAt: true,
} as const;

/**
 * Club HelloAsso credentials, read ONLY by the payment flow
 * (`getHelloAssoCredentialsForCompetition`). The secret is encrypted at rest
 * (#389) and must never be returned by an API nor logged.
 */
export const clubHelloAssoCredentialsSelect = {
  id: true,
  helloAssoClientId: true,
  helloAssoClientSecret: true,
  helloAssoOrgSlug: true,
} as const;

/** Payment connector chosen by a club (#388); NULL = HelloAsso. */
export const clubPaymentProviderSelect = {
  paymentProvider: true,
} as const;

/**
 * Club payment connector status (#388): the chosen connector and whether
 * its credentials are set. The HelloAsso secret is read only to know whether
 * it is set — never returned.
 */
export const clubPaymentProviderStatusSelect = {
  id: true,
  name: true,
  paymentProvider: true,
  helloAssoClientId: true,
  helloAssoClientSecret: true,
  helloAssoOrgSlug: true,
} as const;

/**
 * Club HelloAsso status: what the organizer sees (connected + slug, mode).
 * The secret is read only to know whether it is set — never returned.
 */
export const clubHelloAssoStatusSelect = {
  name: true,
  registrationMode: true,
  helloAssoClientId: true,
  helloAssoClientSecret: true,
  helloAssoOrgSlug: true,
} as const;

/** A club's registration mode (registration policy of its members). */
export const clubRegistrationModeSelect = {
  registrationMode: true,
} as const;

/** A club's name and registration mode (club settings). */
export const clubNameRegistrationModeSelect = {
  name: true,
  registrationMode: true,
} as const;

/** A user's club reference: linked id, or the legacy free-text name. */
export const userClubIdSelect = {
  clubId: true,
} as const;

/** Back-office club page: one member row. */
export const adminClubMemberSelect = {
  id: true,
  firstName: true,
  lastName: true,
  email: true,
  role: true,
  extraRoles: true,
  disabledAt: true,
} as const;

/** Federal committee as managed from the back-office (#649). */
export const adminCommitteeSelect = {
  id: true,
  name: true,
  parentId: true,
  _count: { select: { clubs: true, organizedCompetitions: true } },
} as const;

/** Organising committee of a competition (#649). */
export const competitionCommitteeSelect = {
  organizerCommittee: { select: { id: true, name: true } },
} as const;

/** Club with the committee it belongs to (#649). */
export const committeeClubSelect = {
  id: true,
  name: true,
  committeeId: true,
} as const;

/** Back-office club edit: the editable fields, for the audit diff. */
export const adminClubEditableSelect = {
  id: true,
  name: true,
  registrationMode: true,
  paymentProvider: true,
} as const;

/** Back-office club status toggle: current state + store-review protection. */
export const adminClubStatusSelect = {
  id: true,
  name: true,
  disabledAt: true,
  isStoreReview: true,
} as const;

/** Back-office club deletion: name for the audit row + store-review protection. */
export const adminClubDeletionTargetSelect = {
  id: true,
  name: true,
  isStoreReview: true,
} as const;

/** Existing club an admin attaches a new account to (refused when disabled). */
export const adminClubAttachSelect = {
  id: true,
  name: true,
  disabledAt: true,
} as const;

/** Caller of a club-representative action: roles, club, club status (lot 1c). */
export const userRolesClubSelect = {
  role: true,
  extraRoles: true,
  clubId: true,
  clubName: true,
  club: { select: { disabledAt: true } },
} as const;

/** Check-in operator: roles plus every club name it can be matched on. */
export const userRolesClubNameSelect = {
  ...userRolesClubSelect,
  club: { select: { disabledAt: true, name: true } },
} as const;

/** Competition ownership check / organising club: the club link (#408). */
export const competitionOrganizerSelect = {
  organizerClubId: true,
} as const;

/**
 * Organising-club backfill (#408): the unlinked competition and its label —
 * ids and club names only, no personal data.
 */
export const competitionOrganizerBackfillSelect = {
  id: true,
  organizer: true,
  ...competitionOrganizerSelect,
} as const;

/** FFD sync (#408): the club a competition is currently linked to. */
export const competitionLinkedOrganizerClubSelect = {
  organizerClub: { select: clubIdNameSelect },
} as const;

/**
 * Volunteer check-in link as returned to the organizer: never the stored
 * token column (a SHA-256 hash); the plain token is added once by the caller.
 */
export const volunteerTokenIssuedSelect = {
  id: true,
  competitionId: true,
  expiresAt: true,
  name: true,
  createdAt: true,
} as const;

/**
 * Volunteer check-in link validation: scope and expiry, never the hash — nor
 * the link's name, which may be a person's and must not reach the logs (#529).
 */
export const volunteerTokenAuthSelect = {
  id: true,
  competitionId: true,
  expiresAt: true,
} as const;

/**
 * TEMPORARY — what the FFD épreuves deduction needs to decide whether a
 * synced competition's events may be replaced: its documents, the stored
 * fingerprint, and each event's shape + dependants (registrations, results,
 * schedule). The event list is bounded (`take`), a deduced set never exceeds
 * MAX_DEDUCED_EVENTS (400).
 */
export const competitionEventsDeductionSelect = {
  id: true,
  eventsDescription: true,
  circularUrl: true,
  eventsSource: true,
  eventsFingerprint: true,
  // Programme saved by the club (#442): its events are never replaced.
  programEditedAt: true,
  events: {
    select: {
      category: true,
      ageGroup: true,
      eventType: true,
      level: true,
      eventKind: true,
      _count: {
        select: { registrations: true, results: true, scheduleItems: true },
      },
    },
    take: 500,
  },
} as const;

/**
 * Account deletion (#395): the deleted user's own registrations, read before
 * the transaction deletes them. Event + bib identify the couple, to find the
 * partner's legacy registration and the couple's result row.
 */
export const registrationEventBibSelect = {
  eventId: true,
  bibNumber: true,
} as const;

/**
 * Account deletion (#395): registrations naming the deleted user as partner.
 * Event + holder locate the couple's result row, attached to the holder.
 */
export const registrationEventHolderSelect = {
  eventId: true,
  userId: true,
} as const;

/** Account deletion (#395): partner registrations to confirm by name. */
export const registrationPartnerNameSelect = {
  id: true,
  partnerName: true,
} as const;

/**
 * Backfill of Registration.partnerUserId (#395): the registration, its
 * holder's name (to confirm the reciprocal partnerName) and its couple key.
 */
export const registrationPartnerBackfillSelect = {
  id: true,
  eventId: true,
  userId: true,
  bibNumber: true,
  partnerName: true,
  user: { select: userNameSelect },
} as const;

/**
 * Account deletion (#423): the user's partnerships, to locate their half of
 * the couple label in the inter-club notifications sent to organisers.
 */
export const partnershipMembersSelect = {
  id: true,
  user1Id: true,
  user2Id: true,
} as const;

/** Account deletion (#423): notifications whose body may name the user. */
export const notificationNameScrubSelect = {
  id: true,
  body: true,
  data: true,
} as const;

/**
 * Parental consent (#61): the minor an action is about. The birth date decides
 * whether consent is required; the first name personalises the parent's
 * e-mail; the login address must not be given as the parent's.
 */
export const parentalConsentSubjectSelect = {
  id: true,
  firstName: true,
  email: true,
  birthDate: true,
} as const;

/** Avis de mise à jour de la politique de confidentialité (#734). */
export const privacyPolicySeenVersionSelect = {
  privacyPolicySeenVersion: true,
} as const;

/** Acceptation des CGU par le compte (#894) : version et horodatage. */
export const cguAcceptanceSelect = {
  cguAcceptedVersion: true,
  cguAcceptedAt: true,
} as const;

/** Parental consent (#61): birth date only, for the health-data gate. */
export const userBirthDateSelect = {
  birthDate: true,
} as const;

/**
 * Parental consent (#61): what the minor's app shows of the latest request.
 * Never the token hash nor the hash of the parent's address.
 */
export const parentalConsentStateSelect = {
  status: true,
  parentEmailMasked: true,
  requestedAt: true,
  expiresAt: true,
  grantedAt: true,
  revokedAt: true,
} as const;

/**
 * Parental consent (#61): the request a link designates, as the parent's page
 * needs it — the minor's first name only, never their e-mail or birth date.
 */
export const parentalConsentTokenTargetSelect = {
  id: true,
  userId: true,
  status: true,
  expiresAt: true,
  grantedAt: true,
  revokedAt: true,
  user: { select: { firstName: true } },
} as const;

/**
 * GDPR export (#61): the consent trail of the account. Neither the token hash
 * (a secret) nor the parent's address hash (data of a third party).
 */
export const parentalConsentExportSelect = {
  status: true,
  parentEmailMasked: true,
  cguVersion: true,
  requestedAt: true,
  expiresAt: true,
  grantedAt: true,
  revokedAt: true,
  supersededAt: true,
} as const;

/**
 * Club competition editor (#442): competition fields the programme read and
 * write need (calendar day of the schedule, Article 8 type, FFD origin).
 */
export const competitionProgramHeaderSelect = {
  id: true,
  date: true,
  competitionType: true,
  ffdId: true,
  eventsSource: true,
  programEditedAt: true,
} as const;

/** An event of the club editor, with what locks it (registrations, results). */
export const competitionProgramEventSelect = {
  id: true,
  eventKind: true,
  eventType: true,
  category: true,
  ageGroup: true,
  ageGroups: true,
  level: true,
  openLevels: true,
  position: true,
  _count: { select: { registrations: true, results: true } },
} as const;

/** A schedule slot of the club editor. */
export const competitionProgramScheduleSelect = {
  id: true,
  startTime: true,
  startClock: true,
  durationMinutes: true,
  type: true,
  title: true,
  eventId: true,
} as const;

/**
 * TEMPORARY (#801): what matching an entry of the TopTurnier list of recent
 * competitions needs — the days, the place names, and whether results exist
 * (one event with results is enough: bounded to 1).
 */
export const competitionTopTurnierIndexMatchSelect = {
  id: true,
  title: true,
  date: true,
  endDate: true,
  city: true,
  location: true,
  events: {
    where: { results: { some: {} } },
    select: idOnlySelect,
    take: 1,
  },
} as const;

/**
 * Upper bound of the active disciplines read per dance domain (#1022). The
 * catalog holds a handful per domain (ADR-0026 lists at most six styles per
 * federation family); the bound only keeps the nested read finite.
 */
export const DISCIPLINE_CATALOG_MAX_PER_DOMAIN = 100;

/** A dance and its tempo rules (#1028): the `DanceTempo` of the shared package. */
export const danceTempoSelect = {
  code: true,
  label: true,
  bpmMin: true,
  bpmMax: true,
  beatsPerMeasure: true,
  keywords: true,
  aliases: true,
} as const;

/** Upper bound of the dances read, for one discipline or for all of them. */
export const DANCES_MAX = 500;

/** A discipline as served by the public catalog (#1022), with its dances (#1028). */
export const disciplineCatalogSelect = {
  code: true,
  label: true,
  aliases: true,
  dances: {
    orderBy: [{ position: "asc" }, { code: "asc" }],
    select: danceTempoSelect,
    take: DANCES_MAX,
  },
} satisfies Prisma.DisciplineSelect;

/**
 * A dance domain of the public catalog (#1022, ADR-0026): its capabilities
 * and its ACTIVE disciplines in display order (code as tie-breaker, so the
 * order is stable).
 */
export const danceDomainCatalogSelect = {
  code: true,
  label: true,
  capabilities: true,
  disciplines: {
    where: { active: true },
    orderBy: [{ position: "asc" }, { code: "asc" }],
    select: disciplineCatalogSelect,
    take: DISCIPLINE_CATALOG_MAX_PER_DOMAIN,
  },
  // `satisfies` rather than `as const`: Prisma rejects a readonly `orderBy`
  // array, and the literals still narrow the result type.
} satisfies Prisma.DanceDomainSelect;

/** A discipline as managed from the back-office (#1027), with its usage. */
export const adminDisciplineSelect = {
  id: true,
  code: true,
  label: true,
  position: true,
  active: true,
  aliases: true,
  _count: { select: { clubs: true, users: true, events: true } },
} as const;

/** A dance domain of the back-office catalog: inactive disciplines included. */
export const adminDanceDomainSelect = {
  id: true,
  code: true,
  label: true,
  position: true,
  capabilities: true,
  disciplines: {
    orderBy: [{ position: "asc" }, { code: "asc" }],
    select: adminDisciplineSelect,
    take: DISCIPLINE_CATALOG_MAX_PER_DOMAIN,
  },
} satisfies Prisma.DanceDomainSelect;

/**
 * Legacy discipline columns of a user (#1023): the source of the
 * `UserDiscipline` rows during the dual-write step (ADR-0026 §5, step 2).
 */
export const userDisciplineSourceSelect = {
  category: true,
  passportLevelLatin: true,
  passportLevelStandard: true,
  competitionLevelLatin: true,
  competitionLevelStandard: true,
  // Deprecated single level (#239): still read as a fallback, so mirrored.
  competitionLevel: true,
} as const;

/** Discipline id and stable code, to resolve codes to ids (#1023). */
export const disciplineCodeSelect = {
  id: true,
  code: true,
} as const;

/**
 * A discipline of a club (#1025), with its domain and the capabilities the
 * domain brings to the club (ADR-0026).
 */
export const clubDisciplineSelect = {
  code: true,
  label: true,
  domain: { select: { code: true, label: true, capabilities: true } },
} as const;

/**
 * What decides the capabilities of a user (#1026): their club, and the
 * domains of the disciplines they practise.
 */
export const userCapabilitySourceSelect = {
  clubId: true,
  disciplines: {
    select: {
      discipline: { select: { domain: { select: { capabilities: true } } } },
    },
    take: DISCIPLINE_CATALOG_MAX_PER_DOMAIN,
  },
} as const;

/** First and last name only (no id, no e-mail): a name shown to someone else. */
export const personNameSelect = {
  firstName: true,
  lastName: true,
} as const;

/**
 * Couple request (#875): the account a licence number designates, its club,
 * and its birth date (an adult cannot ask a minor from the app).
 */
export const partnerRequestCandidateSelect = {
  id: true,
  clubId: true,
  birthDate: true,
} as const;

/** Couple request (#875): who may act on it, and at which step. */
export const partnerRequestStateSelect = {
  id: true,
  requesterId: true,
  partnerId: true,
  clubId: true,
  status: true,
} as const;

/** Couple request as returned to its requester (#875). */
export const partnerRequestResponseSelect = {
  id: true,
  partnerLicenseNumber: true,
  status: true,
  createdAt: true,
} as const;

/**
 * Couple request sent, as listed for its requester (#875). The partner's name
 * is read here but returned only once the partner has accepted.
 */
export const partnerRequestSentSelect = {
  ...partnerRequestResponseSelect,
  partner: { select: personNameSelect },
} as const;

/**
 * Couple request received, as listed for the partner (#875). The birth dates
 * only serve the adult-to-minor rule and are never returned.
 */
export const partnerRequestReceivedSelect = {
  id: true,
  status: true,
  createdAt: true,
  requester: { select: { ...personNameSelect, birthDate: true } },
  partner: { select: { birthDate: true } },
  club: { select: { name: true } },
} as const;

/** Dancer of a couple request seen by the club: name, club and suggestion inputs. */
const partnerRequestDancerSelect = {
  ...userNameSelect,
  ...partnershipCandidateSelect,
  club: { select: clubIdNameSelect },
} as const;

/** Couple request waiting for the club (#875): both dancers + suggestion inputs. */
export const partnerRequestClubSelect = {
  id: true,
  createdAt: true,
  partnerRespondedAt: true,
  requester: { select: partnerRequestDancerSelect },
  partner: { select: partnerRequestDancerSelect },
} as const;

/** Club decision on a couple request (#875): the two dancers and the club. */
export const partnerRequestValidationSelect = {
  id: true,
  requesterId: true,
  partnerId: true,
  requester: { select: personNameSelect },
  partner: { select: { ...personNameSelect, clubId: true } },
  club: { select: clubIdNameSelect },
} as const;

/**
 * RGPD export: couple requests sent. Holds the licence number the user typed
 * (their own input), and nothing else about the other person.
 */
export const partnerRequestSentExportSelect = {
  partnerLicenseNumber: true,
  status: true,
  partnerRespondedAt: true,
  clubRespondedAt: true,
  createdAt: true,
} as const;

/** RGPD export: couple requests received (no requester data — third party). */
export const partnerRequestReceivedExportSelect = {
  status: true,
  partnerRespondedAt: true,
  clubRespondedAt: true,
  createdAt: true,
} as const;

/** Membership plan offered by a club (#647). */
export const clubMembershipPlanSelect = {
  id: true,
  label: true,
  description: true,
  priceCents: true,
} as const;

/** A member's membership for one campaign (#647): what was chosen and paid. */
export const clubMembershipSelect = {
  id: true,
  planId: true,
  planLabel: true,
  amountCents: true,
  status: true,
  paymentMethod: true,
  paidAt: true,
  createdAt: true,
} as const;

/**
 * Membership campaign with the plans still offered, in the club's order.
 * A club defines at most MAX_MEMBERSHIP_PLANS of them.
 */
export const clubMembershipCampaignSelect = {
  id: true,
  season: true,
  isOpen: true,
  plans: {
    where: { archivedAt: null },
    select: clubMembershipPlanSelect,
    orderBy: { position: "asc" },
    take: 20,
  },
} as const;

/** RGPD export: the user's club memberships (#647). */
export const clubMembershipExportSelect = {
  planLabel: true,
  amountCents: true,
  status: true,
  paymentMethod: true,
  paidAt: true,
  createdAt: true,
  campaign: { select: { season: true, club: { select: { name: true } } } },
} as const;

/** A workshop of the federal calendar, as listed in the app (#1344). */
export const workshopSelect = {
  id: true,
  title: true,
  startsAt: true,
  endsAt: true,
  city: true,
  organizer: true,
  url: true,
} satisfies Prisma.WorkshopSelect;

/** Any event of the federal calendar but a competition (#1443). */
export const federalEventSelect = {
  ...workshopSelect,
  type: true,
} satisfies Prisma.WorkshopSelect;

/** What decides whether an account may use the partner search (#8). */
export const partnerSearchEligibilitySelect = {
  id: true,
  role: true,
  extraRoles: true,
  birthDate: true,
  ageGroup: true,
  license: { select: { number: true, validUntil: true } },
  partnerSearchSuspension: { select: { userId: true } },
} as const satisfies Prisma.UserSelect;

/** Own profile of the partner search, with every photo and its status. */
export const partnerSearchOwnProfileSelect = {
  id: true,
  visible: true,
  styles: true,
  danceRole: true,
  seekingRole: true,
  goal: true,
  heightCm: true,
  minHeightCm: true,
  maxHeightCm: true,
  region: true,
  about: true,
  photos: {
    select: { id: true, status: true },
    orderBy: { createdAt: "asc" },
    take: 20,
  },
} as const satisfies Prisma.PartnerSearchProfileSelect;

/** Shown to the other dancers: nothing here leads to the account. */
const partnerSearchPublicProfileSelect = {
  id: true,
  styles: true,
  danceRole: true,
  seekingRole: true,
  goal: true,
  heightCm: true,
  minHeightCm: true,
  maxHeightCm: true,
  region: true,
  about: true,
  photos: {
    select: { id: true },
    where: { status: "APPROVED" },
    orderBy: { createdAt: "asc" },
    take: 10,
  },
} as const satisfies Prisma.PartnerSearchProfileSelect;

/** The person behind a profile: checked again at each read, never returned. */
const partnerSearchPersonSelect = {
  ...partnerSearchEligibilitySelect,
  ...competitionLevelsSelect,
  passportLevelLatin: true,
  passportLevelStandard: true,
  firstName: true,
  lastName: true,
  disabledAt: true,
} as const satisfies Prisma.UserSelect;

export const partnerSearchCandidateSelect = {
  ...partnerSearchPublicProfileSelect,
  visible: true,
  user: { select: partnerSearchPersonSelect },
} as const satisfies Prisma.PartnerSearchProfileSelect;

export const partnerSearchMessageSelect = {
  id: true,
  senderId: true,
  body: true,
  createdAt: true,
  readAt: true,
} as const satisfies Prisma.PartnerSearchMessageSelect;

const partnerSearchMatchPersonSelect = {
  ...partnerSearchPersonSelect,
  partnerSearchProfile: { select: partnerSearchPublicProfileSelect },
} as const satisfies Prisma.UserSelect;

/** A conversation and the two people in it. */
export const partnerSearchMatchSelect = {
  id: true,
  userAId: true,
  userBId: true,
  createdAt: true,
  lastActivityAt: true,
  closedAt: true,
  closedById: true,
  userA: { select: partnerSearchMatchPersonSelect },
  userB: { select: partnerSearchMatchPersonSelect },
} as const satisfies Prisma.PartnerSearchMatchSelect;

export const partnerSearchMatchListSelect = {
  ...partnerSearchMatchSelect,
  messages: {
    select: partnerSearchMessageSelect,
    orderBy: { createdAt: "desc" },
    take: 1,
  },
} as const satisfies Prisma.PartnerSearchMatchSelect;

export const partnerSearchBlockSelect = {
  id: true,
  createdAt: true,
  blocked: { select: { firstName: true, lastName: true } },
} as const satisfies Prisma.PartnerSearchBlockSelect;

/** File of a partner search photo, to serve or erase it. */
export const partnerSearchPhotoFileSelect = {
  id: true,
  status: true,
  filePath: true,
  profile: { select: { userId: true } },
} as const satisfies Prisma.PartnerSearchPhotoSelect;

/** Photos waiting for a moderator (#8). */
export const partnerSearchPhotoReviewSelect = {
  id: true,
  createdAt: true,
  profile: {
    select: {
      user: { select: { id: true, firstName: true, lastName: true } },
    },
  },
} as const satisfies Prisma.PartnerSearchPhotoSelect;

const personSelect = { id: true, firstName: true, lastName: true } as const;

export const partnerSearchReportListSelect = {
  id: true,
  reason: true,
  status: true,
  createdAt: true,
  reviewedAt: true,
  reported: {
    select: {
      ...personSelect,
      partnerSearchSuspension: { select: { userId: true } },
    },
  },
} as const satisfies Prisma.PartnerSearchReportSelect;

export const partnerSearchReportDetailSelect = {
  ...partnerSearchReportListSelect,
  comment: true,
  messages: true,
  reporter: { select: personSelect },
  reported: {
    select: {
      ...partnerSearchReportListSelect.reported.select,
      partnerSearchProfile: { select: partnerSearchPublicProfileSelect },
    },
  },
} as const satisfies Prisma.PartnerSearchReportSelect;

/** GDPR export: own words and choices, never what the others wrote. */
export const partnerSearchProfileExportSelect = {
  visible: true,
  styles: true,
  danceRole: true,
  seekingRole: true,
  goal: true,
  heightCm: true,
  minHeightCm: true,
  maxHeightCm: true,
  region: true,
  about: true,
  createdAt: true,
  updatedAt: true,
  photos: { select: { status: true, createdAt: true }, take: 100 },
} as const satisfies Prisma.PartnerSearchProfileSelect;

export const partnerSearchMessageExportSelect = {
  body: true,
  createdAt: true,
} as const satisfies Prisma.PartnerSearchMessageSelect;

export const partnerSearchChoiceExportSelect = {
  liked: true,
  createdAt: true,
} as const satisfies Prisma.PartnerSearchChoiceSelect;

export const partnerSearchBlockExportSelect = {
  createdAt: true,
} as const satisfies Prisma.PartnerSearchBlockSelect;

export const partnerSearchReportExportSelect = {
  reason: true,
  comment: true,
  status: true,
  createdAt: true,
} as const satisfies Prisma.PartnerSearchReportSelect;
