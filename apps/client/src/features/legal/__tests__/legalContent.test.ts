import { LEGAL_DOCUMENTS } from "../legalContent";

describe("privacy policy in the app", () => {
  it("describes the entry QR and offline check-ins (#24)", () => {
    const section = LEGAL_DOCUMENTS.privacy.sections.find((s) =>
      s.heading?.includes("QR d'entrée"),
    );
    expect(section?.body).toContain("30 secondes");
    expect(section?.body).toContain("12 heures");
    expect(section?.body).toContain("heure de scan déclarée");
  });

  it("describes the imported results of people without an account and how to object (#652)", () => {
    const section = LEGAL_DOCUMENTS.privacy.sections.find(
      (s) => s.heading === "Résultats de compétition",
    );
    expect(section?.body).toContain("l'organisateur de la compétition publie");
    expect(section?.body).toContain("Base légale : intérêt légitime");
    expect(section?.body).toContain("privacy@gabin-simond.fr");
    expect(section?.body).toContain("ne sont pas conservés");
  });

  it("names the TopTurnier sources, the temporary public-page read and the bib-number link (#786, #787)", () => {
    const section = LEGAL_DOCUMENTS.privacy.sections.find(
      (s) => s.heading === "Résultats de compétition",
    );
    expect(section?.body).toContain("article 14 du RGPD");
    expect(section?.body).toContain("fichier CSV");
    expect(section?.body).toContain(
      "export HTML du logiciel de compétition TopTurnier",
    );
    expect(section?.body).toContain("y compris des mineurs");
    expect(section?.body).toContain("Temporairement");
    expect(section?.body).toContain("page publique des résultats");
    expect(section?.body).toContain(
      "accès officiel aux données de résultats de la FFD",
    );
    expect(section?.body).toContain("sinon par votre dossard");
    expect(LEGAL_DOCUMENTS.privacy.updatedAt).toBe("28 décembre 2026");
  });

  it("says how a licence is proven and for how long the photo is kept (#987)", () => {
    const body = (heading: string) =>
      LEGAL_DOCUMENTS.privacy.sections.find((s) => s.heading === heading)?.body;
    expect(body("Preuve de licence")).toContain("la photo n'est pas conservée");
    expect(body("Preuve de licence")).toContain("titulaire mineur");
    expect(body("Durées de conservation")).toContain(
      "au plus tard 90 jours après son envoi",
    );
  });

  it("says who sees a club membership, minors included (#647)", () => {
    const section = LEGAL_DOCUMENTS.privacy.sections.find(
      (s) => s.heading === "Adhésions au club",
    );
    expect(section?.body).toContain(
      "Seuls les gestionnaires de votre club actuel",
    );
    expect(section?.body).toContain("y compris mineurs");
  });

  it("states what the Face ID / Touch ID lock keeps on the phone (#943)", () => {
    const qr = LEGAL_DOCUMENTS.privacy.sections.find((s) =>
      s.heading?.includes("QR d'entrée"),
    );
    expect(qr?.body).toContain("sauf verrouillage par Face ID");

    const retention = LEGAL_DOCUMENTS.privacy.sections.find(
      (s) => s.heading === "Durées de conservation",
    );
    expect(retention?.body).toContain("révoquer la session");
    expect(retention?.body).toContain(
      "Verrouillage par Face ID, Touch ID ou l'empreinte digitale",
    );
    expect(retention?.body).toContain("la connexion d'un autre compte");
    expect(retention?.body).not.toContain("supprimé immédiatement");
  });

  it("explains how substantial changes are notified (#734)", () => {
    const section = LEGAL_DOCUMENTS.privacy.sections.find(
      (s) => s.heading === "Modifications de cette politique",
    );
    expect(section?.body).toContain("une seule fois par version");
    expect(section?.body).toContain("pas une nouvelle acceptation");
    expect(section?.body).toContain("J'ai compris");
  });

  it("declares the support access and lists it in the export (#387)", () => {
    const support = LEGAL_DOCUMENTS.privacy.sections.find(
      (s) => s.heading === "Accès support",
    );
    expect(support?.body).toContain("15 minutes");
    expect(support?.body).toContain("journalisé");
    expect(support?.body).toContain("conservées 1 an");
    expect(support?.body).toContain("90 jours");
    expect(support?.body).not.toContain("pas encore fixée");

    const retention = LEGAL_DOCUMENTS.privacy.sections.find(
      (s) => s.heading === "Durées de conservation",
    );
    expect(retention?.body).toContain(
      "Journal des accès support : 1 an, puis suppression automatique",
    );

    const rights = LEGAL_DOCUMENTS.privacy.sections.find(
      (s) => s.heading === "Vos droits (RGPD)",
    );
    expect(rights?.body).toContain("les accès support à votre compte");
    expect(rights?.body).toContain("vos sessions de connexion");
    expect(rights?.body).toContain("journal d'audit des administrateurs");
  });

  it("reserves the support access to administrators and lists the blocked actions (#733)", () => {
    const support = LEGAL_DOCUMENTS.privacy.sections.find(
      (s) => s.heading === "Accès support",
    );
    expect(support?.body).toContain("un administrateur, et lui seul");
    expect(support?.body).toContain("les membres du staff n'ont pas cet accès");
    expect(support?.body).not.toContain("un membre du staff peut");
    expect(support?.body).not.toContain("obligatoire pour le staff");
    expect(support?.body).toContain("aucun second accès");
    expect(support?.body).toContain("identifiants HelloAsso");
    expect(support?.body).toContain("moyen de paiement en ligne d'un club");
    expect(support?.body).toContain(
      "enregistrer un appareil pour recevoir vos notifications",
    );
    expect(support?.body).toContain("préférences de notification");
    expect(support?.body).toContain("l'expiration au bout de 15 minutes");

    const rights = LEGAL_DOCUMENTS.privacy.sections.find(
      (s) => s.heading === "Vos droits (RGPD)",
    );
    expect(rights?.body).not.toContain("date de fin lorsqu'elle est connue");
    expect(rights?.body).toContain("expiration au bout de 15 minutes");
  });

  it("blocks the licence QR, the Wallet pass and the renewal writes under support access (#759, #760)", () => {
    const support = LEGAL_DOCUMENTS.privacy.sections.find(
      (s) => s.heading === "Accès support",
    );
    expect(support?.body).toContain("ni le QR de la licence");
    expect(support?.body).toContain("ni le pass Apple Wallet qui le porte");
    expect(support?.body).toContain(
      "démarrer, compléter ou envoyer une demande de renouvellement de licence",
    );
    // Reading stays allowed, and traced.
    expect(support?.body).toContain(
      "Il peut consulter vos demandes de renouvellement de licence",
    );
  });

  it("journals the writes of a support session and blocks the lasting ones (#761)", () => {
    const support = LEGAL_DOCUMENTS.privacy.sections.find(
      (s) => s.heading === "Accès support",
    );
    expect(support?.body).toContain("Chaque écriture faite pendant la session");
    expect(support?.body).toContain(
      "y compris celles refusées par un contrôle d'autorisation",
    );
    expect(support?.body).toContain("jamais le contenu envoyé");
    expect(support?.body).toContain("vous désinscrire d'une compétition");
    expect(support?.body).toContain("mettre fin à un partenariat");
    expect(support?.body).toContain("mode d'inscription du club");
    expect(support?.body).toContain("licence WDSF");

    const rights = LEGAL_DOCUMENTS.privacy.sections.find(
      (s) => s.heading === "Vos droits (RGPD)",
    );
    expect(rights?.body).toContain(
      "avec les écritures faites pendant chaque session",
    );
  });

  it("lists the health-data access journal in the export (#732)", () => {
    const rights = LEGAL_DOCUMENTS.privacy.sections.find(
      (s) => s.heading === "Vos droits (RGPD)",
    );
    expect(rights?.body).toContain("les accès à vos données de santé");
    expect(rights?.body).toContain("qualité de l'auteur, sans son identité");
    expect(rights?.body).not.toContain("à ce jour le journal des accès");
  });

  it("declares the retention of the back-office audit trail (#741)", () => {
    const retention = LEGAL_DOCUMENTS.privacy.sections.find(
      (s) => s.heading === "Durées de conservation",
    );
    expect(retention?.body).toContain(
      "Journal des modifications faites par l'administration : 1 an, puis suppression automatique",
    );
  });
});

describe("couple requests in the privacy policy (#875)", () => {
  it("states the recipients, the minor rule, the retention and the export", () => {
    const privacy = LEGAL_DOCUMENTS.privacy;
    const section = privacy.sections.find(
      (s) => s.heading === "Demandes de couple",
    );
    expect(section?.body).toContain("numéro de licence exact");
    expect(section?.body).toContain(
      "votre nom, votre prénom et le nom de votre club",
    );
    expect(section?.body).toContain("les noms des deux danseurs");
    expect(section?.body).toContain("Un adulte ne peut pas joindre un mineur");
    const body = (heading: string) =>
      privacy.sections.find((s) => s.heading === heading)?.body;
    // Nobody learns from the answer that a number is a minor's.
    expect(section?.body).toContain(
      "y compris s'il est celui d'un licencié mineur",
    );
    expect(section?.body).not.toContain("5 refus");
    expect(body("Durées de conservation")).toContain(
      "Demandes de couple : supprimées automatiquement 30 jours après leur clôture",
    );
    expect(body("Durées de conservation")).not.toContain("refus comptés");
    expect(body("Vos droits (RGPD)")).toContain("vos demandes de couple");
  });
});

describe("partner search in the privacy policy (#8)", () => {
  it("states who sees what, the checks, the retention and the export", () => {
    const body = (heading: string) =>
      LEGAL_DOCUMENTS.privacy.sections.find((s) => s.heading === heading)?.body;
    const section = body("Recherche de partenaire");
    expect(section).toContain("réservée aux licenciés adultes");
    expect(section).toContain(
      "jamais votre nom complet, votre âge, votre club",
    );
    expect(section).toContain(
      "vérifient chaque photo avant qu'elle soit visible",
    );
    expect(section).toContain("les 30 derniers messages");
    expect(body("Durées de conservation")).toContain(
      "discussion effacée 1 an après le dernier message",
    );
    expect(body("Vos droits (RGPD)")).toContain(
      "votre recherche de partenaire",
    );
  });
});

describe("CGU in the app", () => {
  it("describes the explicit acceptance per account, never tacit acceptance (#928)", () => {
    const cgu = LEGAL_DOCUMENTS.cgu;
    const changes = cgu.sections.find(
      (s) => s.heading === "9. Modification des conditions",
    );
    expect(changes?.body).toContain(
      "chaque compte doit l'accepter explicitement",
    );
    expect(changes?.body).toContain("version et date");
    expect(changes?.body).toContain("jamais réputée acceptée");
    expect(cgu.sections[0].body).toContain("pour chaque compte");
    expect(cgu.updatedAt).toBe("3 novembre 2026");
    for (const section of cgu.sections) {
      expect(section.body).not.toContain("vaut acceptation");
    }
  });
});

describe("accessibility page (#22)", () => {
  const body = LEGAL_DOCUMENTS.accessibility.sections
    .map((section) => section.body)
    .join("\n");

  it("does not claim a conformity nobody has audited", () => {
    expect(body).toContain("Aucun audit d'accessibilité");
    expect(body).toContain("« non conforme »");
  });

  it("says how to report a difficulty", () => {
    expect(body).toContain("Signaler un problème");
    expect(body).toContain("contact@gabin-simond.fr");
  });
});
