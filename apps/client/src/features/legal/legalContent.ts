/**
 * Textes légaux de l'application (#424).
 *
 * Version courte, affichée dans l'app par LegalScreen. La version de référence
 * vit dans docs/legal/ et est publiée sur le site ; les deux doivent rester
 * cohérentes — toute évolution des données collectées ou des sous-traitants se
 * répercute ici ET là-bas.
 *
 * ⚠️ Non relus par un juriste à ce jour. Ils décrivent les traitements
 * réellement implémentés, ce qui est le minimum, pas une validation juridique.
 */

export type LegalDoc = "cgu" | "privacy" | "mentions" | "accessibility";

export interface LegalSection {
  heading?: string;
  body: string;
}

export interface LegalDocument {
  title: string;
  updatedAt: string;
  sections: LegalSection[];
}

export const LEGAL_DOCUMENTS: Record<LegalDoc, LegalDocument> = {
  // Not the official accessibility statement (it needs an audit, #22): what
  // the app does, its known gaps (docs/exploitation/accessibilite.md) and how
  // to report a difficulty. App only, no counterpart in docs/legal/.
  accessibility: {
    title: "Accessibilité",
    updatedAt: "29 décembre 2026",
    sections: [
      {
        body: "FFD Connect doit pouvoir être utilisée par tout le monde, y compris avec un lecteur d'écran, un texte agrandi ou des animations réduites. Cette page dit ce qui est en place, ce qui manque et comment signaler une difficulté.",
      },
      {
        heading: "Où en est l'application",
        body: "Aucun audit d'accessibilité n'a encore été mené. Sans audit, l'application est à considérer comme « non conforme » au référentiel français (RGAA) : cette mention ne préjuge pas du résultat. Le code a été relu et contrôlé en interne, ce qui ne remplace pas un audit.",
      },
      {
        heading: "Ce qui est en place",
        body: "• Lecteur d'écran (VoiceOver, TalkBack) : les boutons et les champs ont un nom, les titres sont signalés, une ligne de résultat est lue en une phrase et les messages d'erreur sont annoncés.\n• Taille du texte : l'application suit le réglage de votre téléphone.\n• Contraste : les couleurs des textes sont choisies pour rester lisibles en thème clair et en thème sombre.\n• Animations : elles sont réduites si votre téléphone le demande.\n• Mots de passe : votre gestionnaire de mots de passe peut les remplir.",
      },
      {
        heading: "Ce qui manque",
        body: "• Sur iPhone, l'application reste en position verticale.\n• Le texte ne s'agrandit pas complètement à quelques endroits : barre d'onglets, carte de licence, plan de salle, compteurs et chronomètre du lecteur.\n• Les parcours complets au lecteur d'écran et l'usage avec un clavier externe n'ont pas encore été vérifiés de bout en bout.",
      },
      {
        heading: "Signaler une difficulté",
        body: "Quelque chose est illisible, muet ou impossible à atteindre ? Dites-le depuis Réglages → Signaler un problème, ou écrivez à contact@gabin-simond.fr. Indiquez l'écran concerné, votre téléphone et l'aide que vous utilisez (lecteur d'écran, texte agrandi…).",
      },
    ],
  },
  mentions: {
    title: "Mentions légales",
    updatedAt: "6 juillet 2026",
    sections: [
      {
        heading: "Éditeur de l'application",
        body: "FFD Connect est éditée par Gabin Simond, personne physique agissant à titre non professionnel.\nContact : contact@gabin-simond.fr\n\nFFD Connect n'est pas une application officielle de la Fédération Française de Danse : la fédération n'en est ni l'éditrice, ni l'hébergeuse, ni la responsable de traitement, et ne l'a pas endossée.",
      },
      {
        heading: "Directeur de la publication",
        body: "Gabin Simond.",
      },
      {
        heading: "Hébergement",
        body: "Les services backend et les données sont hébergés par Microsoft Azure (Microsoft Ireland Operations Ltd, One Microsoft Place, South County Business Park, Leopardstown, Dublin 18, Irlande), dans des centres de données situés dans l'Union européenne.",
      },
      {
        heading: "Propriété intellectuelle",
        body: "L'application, sa charte graphique et ses contenus sont protégés par le droit de la propriété intellectuelle. Toute reproduction non autorisée est interdite. Les marques et logos de la Fédération Française de Danse appartiennent à leurs titulaires respectifs.",
      },
    ],
  },

  cgu: {
    title: "Conditions générales d'utilisation",
    updatedAt: "3 novembre 2026",
    sections: [
      {
        heading: "1. Objet",
        body: "Les présentes conditions encadrent l'utilisation de l'application FFD Connect, projet indépendant non affilié à la Fédération Française de Danse, qui permet aux licenciés, clubs et officiels de gérer licences, inscriptions aux compétitions, musiques d'entraînement et résultats. Vous acceptez ces conditions de façon explicite, dans l'application, pour chaque compte : l'acceptation est demandée avant d'utiliser les fonctionnalités du compte et enregistrée sur celui-ci (§9). Sans compte (invité), vous les acceptez de la même façon, sur votre appareil.",
      },
      {
        heading: "2. Compte et licence",
        body: "L'inscription requiert une licence fédérale valide. Vous êtes responsable de la confidentialité de vos identifiants. Un compte est strictement personnel ; les comptes club sont réservés aux représentants habilités.",
      },
      {
        heading: "3. Usage acceptable",
        body: "Vous vous engagez à ne pas détourner l'application de son usage sportif : pas d'usurpation d'identité, pas de tentative d'accès non autorisé, pas d'import de contenus dont vous ne détenez pas les droits (notamment des enregistrements musicaux protégés).",
      },
      {
        heading: "4. Inscriptions et paiements",
        body: "Les inscriptions aux compétitions sont soumises au règlement sportif de la fédération. Les paiements éventuels sont opérés par HelloAsso, selon ses propres conditions.",
      },
      {
        heading: "5. Certificat médical",
        body: "Le certificat médical déposé pour renouveler une licence est vérifié par une personne : l'éditeur, en tant qu'administrateur de la plateforme. La lecture automatique du document ne fournit que des indices et ne décide pas du renouvellement. Le dépôt vaut consentement explicite à ce traitement, y compris à la consultation du certificat par l'éditeur ; pour un mineur, ce consentement est donné par son représentant légal (§6). En cas de refus, le motif et, le cas échéant, un commentaire vous sont communiqués dans l'application.",
      },
      {
        heading: "6. Mineurs",
        body: "Un mineur peut créer un compte avec l'accord d'un titulaire de l'autorité parentale (« représentant légal »). Il indique son adresse e-mail, à l'inscription ou depuis son profil ; le représentant légal reçoit un lien pour donner son accord. Tant que cet accord n'est pas donné, le compte est limité : aucun certificat médical ne peut être déposé. En donnant son accord, le représentant légal accepte les présentes conditions pour le mineur et consent explicitement au traitement de son certificat médical. Il peut retirer son accord à tout moment avec le même lien : le compte redevient limité et les certificats médicaux du mineur sont supprimés. La qualité de mineur est déduite de la date de naissance encodée dans le numéro de licence ; un majeur n'est jamais concerné.",
      },
      {
        heading: "7. Disponibilité et responsabilité",
        body: "Le service est fourni « en l'état », en version bêta. L'éditeur ne garantit pas une disponibilité continue et ne saurait être tenu responsable des dommages indirects liés à l'utilisation de l'application.",
      },
      {
        heading: "8. Résiliation",
        body: "Vous pouvez supprimer votre compte à tout moment depuis Réglages → Confidentialité et données. L'éditeur peut suspendre un compte en cas de violation des présentes conditions.",
      },
      {
        heading: "9. Modification des conditions",
        body: "Ces conditions peuvent être modifiées ; la date de dernière mise à jour figure en tête du texte. En cas de changement substantiel, la nouvelle version vous est présentée dans l'application, et chaque compte doit l'accepter explicitement pour continuer à utiliser ses fonctionnalités : elle n'est jamais réputée acceptée du seul fait que vous continuez à utiliser l'application. L'acceptation (version et date) est enregistrée sur votre compte, figure dans votre export, et cet enregistrement est supprimé avec le compte. Si vous ne souhaitez pas accepter une nouvelle version, vous pouvez demander la suppression de votre compte par e-mail à privacy@gabin-simond.fr ; la suppression depuis les Réglages n'est accessible qu'après acceptation.",
      },
      {
        heading: "10. Droit applicable",
        body: "Les présentes conditions sont soumises au droit français. Tout litige relève des juridictions françaises compétentes.",
      },
    ],
  },

  privacy: {
    title: "Politique de confidentialité",
    updatedAt: "28 décembre 2026",
    sections: [
      {
        heading: "Responsable de traitement",
        body: "Gabin Simond, éditeur de l'application. Contact pour toute question relative aux données personnelles : privacy@gabin-simond.fr\nL'éditeur n'est pas tenu de désigner un délégué à la protection des données.",
      },
      {
        heading: "Données collectées",
        body: "• Identité : nom, prénom, date de naissance, email\n• Compte : acceptation des CGU (version et date)\n• Licence fédérale : numéro, catégorie, club, validité, niveau (passeport danse), classement\n• Preuve de licence : photo de votre attestation, numéro saisi, statut, dates, motif d'un refus\n• Compétitions : inscriptions, résultats, partenariats, demandes de couple (numéro de licence du partenaire que vous saisissez)\n• Recherche de partenaire (adultes volontaires) : profil, photos, choix, messages, blocages et signalements\n• Adhésion au club, pour chaque saison : tarif, montant, moyen de règlement, statut et dates (aucune coordonnée bancaire)\n• Santé : certificat médical d'aptitude, informations extraites par OCR, motif d'un refus et commentaire de l'administrateur (données sensibles, article 9 du RGPD)\n• Accord parental (mineurs) : statut de la demande, dates, version des CGU acceptée, adresse e-mail du représentant légal masquée et son empreinte (l'adresse elle-même n'est pas conservée)\n• Techniques : jetons d'authentification (chiffrés), jeton de notification de l'appareil, signalements de bugs\n• Usage anonyme : écrans consultés et durée, principaux événements, plateforme, version de l'application, espace actif et, pour une consultation de compétition, l'identifiant de la compétition — rattachés à un identifiant d'installation aléatoire renouvelé chaque mois, jamais à votre compte\n• Pass Wallet (si vous ajoutez votre licence au Wallet) : nom, prénom, numéro et type de licence, date de fin de validité, QR code signé",
      },
      {
        heading: "Finalités et bases légales",
        body: "• Gestion des licences et compétitions — exécution du contrat / mission fédérale\n• Adhésions de saison au club et suivi de leur règlement — exécution du contrat (adhésion au club)\n• Mise en relation des licenciés adultes qui cherchent un partenaire — exécution du contrat, à votre demande ; vérification des photos et traitement des signalements — intérêt légitime (protéger les utilisateurs)\n• Vérification du certificat médical (lecture automatique et vérification par l'éditeur) — consentement explicite (article 9-2-a du RGPD)\n• Accord du représentant légal d'un mineur et preuve de cet accord — obligation légale (articles 7 et 8 du RGPD)\n• Authentification et sécurité du compte — intérêt légitime\n• Notifications (rappels d'échéance, résultats, annonces de votre club) — consentement / intérêt légitime\n• Mesure d'audience anonyme de l'application — intérêt légitime (exemptée de consentement), désactivable dans Réglages → Confidentialité et données → Mesure d'audience anonyme\n• Ajout de la licence à Apple Wallet ou Google Wallet — exécution du contrat, à la demande\n• Assistance (accès « se connecter en tant que ») — intérêt légitime, base à valider\n• Empêcher qu'une autre personne reprenne la licence d'un compte supprimé — intérêt légitime\n• Vérifier que la licence saisie est bien la vôtre — intérêt légitime (protéger les titulaires de licence contre l'usurpation)\nAucune donnée n'est vendue ni transmise à des tiers à des fins publicitaires.",
      },
      {
        heading: "Vérification du certificat médical",
        body: "Votre certificat médical est vérifié par une personne : l'éditeur, en tant qu'administrateur de la plateforme (à ce jour le seul). Tant que votre demande est en attente, il peut ouvrir le fichier et voir les informations lues automatiquement, qui ne sont que des indices. Chaque ouverture est tracée, sans le contenu du document, comme chaque consultation de votre demande lors d'un accès support, chaque export de vos données et chaque suppression d'un certificat (par vous, par un administrateur ou par la purge automatique) : qui, en quelle qualité, quoi, quand et par quel point d'entrée. Une fois la demande traitée, le fichier n'est plus consultable. En cas de refus, vous voyez dans l'application le motif et, le cas échéant, un commentaire de l'administrateur.",
      },
      {
        heading: "Preuve de licence",
        body: "Saisir un numéro de licence ne suffit pas à la rattacher à un compte : l'application demande une photo de votre attestation de licence. Elle est lue automatiquement pour y chercher le numéro saisi, votre nom et votre prénom. Si tout concorde et qu'aucun compte n'a jamais eu cette licence, elle est rattachée aussitôt et la photo n'est pas conservée. Dans les autres cas, y compris pour un titulaire mineur, un administrateur ouvre la photo et décide ; chaque consultation est tracée, sans le contenu. Aucun refus n'est automatique. Si la licence est rattachée au compte d'une autre personne, l'administrateur voit le nom de cette personne et peut la lui retirer après vérification : elle en est prévenue. En cas de refus, vous voyez le motif et pouvez envoyer une autre photo.",
      },
      {
        heading: "Mineurs : accord parental",
        body: "Tout utilisateur de moins de 18 ans (d'après la date de naissance encodée dans son numéro de licence) a besoin de l'accord d'un représentant légal. Il indique son adresse e-mail ; un lien valable 7 jours lui est envoyé (par Resend). Sur la page du lien, le représentant légal donne deux accords distincts : le traitement des données du mineur, et le traitement explicite de son certificat médical. L'accord est horodaté et rattaché à la version des CGU.\nTant que l'accord n'est pas donné, ou après son retrait, aucun certificat médical ne peut être déposé ni soumis. Le représentant légal peut retirer son accord à tout moment avec le même lien : une demande de renouvellement en attente revient en brouillon, les informations lues sur les certificats sont effacées immédiatement et les fichiers supprimés au plus tard dans l'heure.\nL'adresse du représentant légal n'est pas conservée en clair (seules une forme masquée et une empreinte le sont) ; la page du lien ne lui montre que le prénom du mineur. Si le numéro de licence ne permet pas de connaître l'âge, le compte n'est pas soumis à ce dispositif à ce jour (point en cours d'arbitrage).",
      },
      {
        heading: "Demandes de couple",
        body: "Depuis l'onglet Carrière, vous pouvez demander à former un couple avec un partenaire désigné par son numéro de licence exact. Ce numéro est conservé avec la demande. Vous n'apprenez rien du partenaire avant qu'il accepte : la réponse est la même que le numéro corresponde à un compte ou non, y compris s'il est celui d'un licencié mineur.\n• Le partenaire reçoit votre nom, votre prénom et le nom de votre club, et accepte ou refuse.\n• Une fois qu'il a accepté, vous voyez son nom, et les gestionnaires de votre club (si vous en êtes toujours membre) voient les noms des deux danseurs, leur club et la catégorie et le niveau suggérés ; le club valide ou refuse. Si le partenaire est licencié dans un autre club, ce club confirme aussi le couple.\n• Un adulte ne peut pas joindre un mineur depuis l'application : sa demande est enregistrée comme pour un numéro inconnu, le mineur n'est pas prévenu et l'adulte n'en est pas informé. C'est alors le club qui déclare le couple. Si un mineur envoie une demande à un autre mineur puis devient majeur avant la réponse, la demande prend fin : elle n'apparaît plus dans les demandes reçues du mineur et ne peut plus être acceptée. La notification déjà reçue, qui porte le nom du demandeur, reste dans le fil du mineur. Cette règle s'appuie sur les dates de naissance connues de l'application : sans date, un danseur est considéré comme majeur.",
      },
      {
        heading: "Recherche de partenaire",
        body: "La recherche de partenaire est facultative et réservée aux licenciés adultes : une licence valide et une date de naissance d'au moins 18 ans sont exigées, et un compte dont l'âge est inconnu n'y a pas accès. Rien n'est montré tant que vous n'avez pas créé de profil.\n• Les autres licenciés adultes qui ont un profil visible voient votre prénom et l'initiale de votre nom, vos danses et votre niveau, votre rôle, votre objectif, votre taille, le rôle et la taille que vous recherchez, votre région, votre présentation et vos photos acceptées ; jamais votre nom complet, votre âge, votre club ni votre e-mail.\n• La personne avec qui le choix est réciproque lit vos messages et voit si vous avez lu les siens. Un choix non réciproque ou un blocage ne lui est jamais révélé.\n• Les administrateurs vérifient chaque photo avant qu'elle soit visible. En cas de signalement, ils voient le motif, le commentaire, votre profil et les 30 derniers messages de la discussion signalée, et n'ont pas accès aux autres discussions. Chaque consultation est tracée.\nLa position et les autres informations cachées d'une photo sont retirées à l'envoi. Un filtre automatique refuse certains mots. Après un signalement, un administrateur peut suspendre votre accès à la recherche ; pour contester : contact@gabin-simond.fr. Vous pouvez masquer ou supprimer votre profil à tout moment sans supprimer votre compte.",
      },
      {
        heading: "Adhésions au club",
        body: "Votre club peut proposer ses tarifs d'adhésion pour une saison. Quand vous en choisissez un, ou quand votre club enregistre votre règlement, sont conservés : le tarif choisi, son montant, le moyen de règlement, le statut et les dates. Le règlement se fait directement auprès du club : aucune coordonnée bancaire ne passe par cette fonction.\nSeuls les gestionnaires de votre club actuel les voient : la liste de leurs membres, y compris mineurs, avec le nom, le prénom et l'adhésion de la saison (réglée, en attente ou non renouvelée), sans e-mail, ni âge, ni numéro de licence. Les autres membres ne voient jamais votre adhésion, et un club que vous avez quitté ne la voit plus.",
      },
      {
        heading: "Annonces de votre club",
        body: "Votre club actuel peut envoyer un message à tous ses membres, y compris mineurs. Vous le recevez en notification, au nom du club, et il reste dans votre centre de notifications. Le club ne choisit pas les destinataires, ne voit que leur nombre et ne sait pas qui a lu ; vous ne pouvez pas y répondre depuis l'application. Il ne peut pas envoyer plus de 3 annonces en 24 heures.\nVous pouvez couper ces notifications dans Réglages → Notifications.\nSont conservés : le message, sa date, le nombre de destinataires et le nom de la personne qui l'a envoyé, visible des gestionnaires du club.",
      },
      {
        heading: "Pass Apple Wallet et Google Wallet",
        body: "L'ajout de votre licence à Apple Wallet ou Google Wallet est facultatif et n'a lieu que sur votre demande. Le pass contient vos nom et prénom, votre numéro et type de licence, sa date de fin de validité et un QR code signé par FFD Connect. Aucune donnée de santé n'y figure.\nApple Wallet le conserve sur votre appareil (Apple peut le synchroniser entre vos appareils selon vos réglages). Pour Google Wallet, FFD Connect transmet ces données à Google, qui les enregistre et les associe à votre compte Google ; cet ajout est réservé aux licenciés majeurs.\nLe pass est une copie de vos informations au moment de l'ajout. À la suppression de votre compte FFD Connect, le pass Google Wallet est vidé de vos données chez Google. La carte reste sur votre téléphone, comme le pass Apple Wallet : supprimez-la depuis l'application Wallet.",
      },
      {
        heading: "Contrôle d'entrée aux compétitions (QR d'entrée)",
        body: "Le QR d'entrée de votre E-Licence change toutes les 30 secondes. Il contient votre numéro de licence, l'identifiant interne de la licence et vos nom et prénom, signés par le serveur FFD Connect : un organisateur ou un bénévole peut le vérifier même sans réseau et voir à qui il appartient. Pour qu'il fonctionne sans réseau, votre téléphone garde les QR des 12 prochaines heures ; ils sont effacés à la déconnexion, sauf verrouillage par Face ID, Touch ID ou l'empreinte digitale (voir « Durées de conservation »).\nUn scan fait sans réseau reste sur le téléphone du scanner (avec, pour un bénévole, son lien d'accès) jusqu'au retour du réseau, 12 heures au plus, puis est envoyé au serveur avec l'heure du scan. Le check-in enregistre l'heure de réception par le serveur et, pour un scan hors ligne, l'heure de scan déclarée ; ces informations suivent la durée de conservation de votre inscription.",
      },
      {
        heading: "Accès support",
        body: "Pour répondre à une demande d'assistance, un administrateur, et lui seul, peut ouvrir l'application telle que vous la voyez (« se connecter en tant que ») ; les membres du staff n'ont pas cet accès. Cet accès est encadré : un administrateur ne peut jamais être ciblé, aucun second accès ne peut être ouvert depuis une session en cours, et le motif est facultatif. Un compte désactivé ne peut pas être ciblé. La session dure 15 minutes, sans renouvellement ; elle prend fin aussitôt si l'administrateur perd son rôle ou si son compte est désactivé.\nPendant la session, l'intervenant ne peut pas exporter vos données, supprimer le compte, changer le mot de passe, obtenir un QR d'entrée (ni le lot de QR tournants, ni le QR de la licence, ni le pass Apple Wallet qui le porte), démarrer, compléter ou envoyer une demande de renouvellement de licence, envoyer une preuve de licence, demander un accord parental, importer ou supprimer des résultats de compétition, saisir ou modifier les identifiants HelloAsso ou le moyen de paiement en ligne d'un club, enregistrer un appareil pour recevoir vos notifications, modifier vos préférences de notification, vous désinscrire d'une compétition ou désinscrire un membre du club, mettre fin à un partenariat, changer le mode d'inscription du club, envoyer une annonce aux membres d'un club, ni lier ou retirer votre licence WDSF. Il peut consulter vos demandes de renouvellement de licence ; chaque consultation est tracée.\nChaque accès est journalisé : date de début, motif, rôle de l'intervenant et date de fin (celle où l'intervenant a mis fin à la session ou, à défaut, l'expiration au bout de 15 minutes). Chaque écriture faite pendant la session (toute action autre qu'une consultation, y compris celles refusées par un contrôle d'autorisation) est également journalisée : type d'action, point d'entrée sans identifiant ni paramètre, résultat et date ; jamais le contenu envoyé. Le motif est celui saisi par l'intervenant : la saisie doit éviter toute donnée personnelle de tiers. Ces informations figurent dans votre export, sans l'identité de l'intervenant. L'adresse IP de l'intervenant est conservée en base dans cette piste d'audit, mais n'est pas communiquée ; au bout de 90 jours, elle est réduite à son réseau. Ces traces sont conservées 1 an, puis supprimées automatiquement ; elles subsistent après la suppression du compte jusqu'au terme de ce délai.",
      },
      {
        heading: "Résultats de compétition",
        body: "Les classements affichés sont ceux que l'organisateur de la compétition publie. Ils ne sont pas collectés auprès des danseurs concernés (article 14 du RGPD) : un membre du staff, un administrateur ou le club organisateur les importe à partir du classement publié ou remis par l'organisateur, en fichier CSV ou sous la forme de l'export HTML du logiciel de compétition TopTurnier : épreuve, tour, rang, nom du couple, dossard, club et, lorsqu'ils figurent au classement, les numéros de licence. Ils nomment aussi des danseurs sans compte FFD Connect, y compris des mineurs.\n• Temporairement, en attendant un accès officiel aux données de résultats de la FFD, le staff ou un administrateur peut aussi faire lire cet export TopTurnier sur la page publique des résultats où l'organisateur l'a publié (sites autorisés, à la demande, jamais de relevé automatique) ; mêmes données, même finalité, mêmes règles.\n• Les classements internationaux sont lus à la demande auprès du service officiel de la World DanceSport Federation (WDSF), qui les publie : rang, nom et pays, y compris pour des mineurs et des personnes sans compte. Le numéro WDSF et l'année de naissance transmis par ce service ne sont ni affichés ni conservés avec le classement. La copie est gardée 7 jours au plus et n'est rattachée à aucun compte : la suppression d'un compte ne la modifie pas.\n• Un résultat est rattaché à votre compte par votre numéro de licence lorsque le classement l'indique, sinon par votre dossard comparé aux inscriptions à l'épreuve ; ce rattachement sert uniquement au palmarès et à la notification. Les numéros de licence ne sont pas conservés avec le résultat.\n• Base légale : intérêt légitime à présenter des résultats déjà rendus publics par l'organisateur ; aucune autre donnée n'est collectée sur les personnes sans compte.\n• Toute personne nommée, avec ou sans compte, peut s'opposer à l'affichage de son nom : privacy@gabin-simond.fr, en précisant la compétition. Le nom, le dossard et le club sont alors retirés dans le mois ; seuls l'épreuve, le tour et le rang restent, avec le nombre de participants, le statut et les marques de la ligne, et un import ultérieur ne les republie pas. Dans les classements WDSF de l'application, le nom est remplacé par « Nom masqué » et le numéro WDSF est conservé dans ce seul but ; le site de la WDSF relève de la WDSF.\n• Après la suppression d'un compte, une empreinte de ses numéros de licence (calculée avec une clé secrète, qui ne permet pas de retrouver le numéro) est conservée pour qu'un classement importé plus tard ne republie pas son nom.\n• La licence reste dans l'application, détachée du compte, avec la date à laquelle elle a été libérée. Cette date et l'empreinte servent à empêcher qu'une autre personne rattache la licence à un nouveau compte avec son seul numéro : une nouvelle inscription avec ce numéro, la vôtre comprise, n'obtient pas la licence tant qu'un administrateur n'a pas vérifié l'attestation de licence de la personne (intérêt légitime).",
      },
      {
        heading: "Durées de conservation",
        body: "• Compte : jusqu'à suppression, et au plus tard 3 ans après la dernière connexion ; l'acceptation des CGU est supprimée avec lui\n• Certificat médical : au plus tard 12 mois après la fin de sa validité ; un certificat refusé, au plus tard 30 jours après la décision\n• Preuve de licence : photo effacée dès qu'elle est vérifiée, et au plus tard 90 jours après son envoi ; le numéro, le statut, les dates et le motif sont conservés tant que le compte existe\n• Résultats de compétition : après la suppression du compte, conservés sans aucun lien avec votre compte ni votre nom, pour ne pas fausser le classement des autres couples (l'épreuve, le tour, le classement, le nombre de participants, le statut et les marques subsistent) ; les classements FFD étant publics à la source, il s'agit d'une pseudonymisation ; un résultat de couple rattaché au compte de votre partenaire reste le sien, votre nom y étant remplacé par « Partenaire supprimé »\n• Licence d'un compte supprimé : la date à laquelle elle a été libérée est conservée tant que la licence existe dans l'application ; l'empreinte des numéros de licence suit la durée des résultats importés\n• Accord parental : conservé tant que le compte existe, supprimé avec lui ; un lien non confirmé cesse d'être valable 7 jours après son envoi\n• Demandes de couple : supprimées automatiquement 30 jours après leur clôture (refus, annulation, validation), ou 90 jours après leur dernière évolution si elles restent sans réponse ; supprimées plus tôt avec le compte du demandeur, celui du partenaire ou le club du demandeur\n• Recherche de partenaire : profil et photos jusqu'à ce que vous les supprimiez ; photo refusée effacée dès la décision ; discussion effacée 1 an après le dernier message, ou 30 jours après qu'une des deux personnes l'a quittée ; signalement et copie des messages effacés 1 an après la décision ; suspension conservée tant que le compte existe ; tout est supprimé avec le compte\n• Adhésions au club : conservées tant que le compte existe, supprimées avec lui (et si votre club retire l'adhésion ou est supprimé de l'application)\n• Jetons de session : 30 jours maximum ; à la déconnexion (sauf verrouillage ci-dessous), ils sont effacés du téléphone et l'application demande au serveur de révoquer la session ; sans réseau, la session expire d'elle-même au terme de ce délai\n• Jeton de notification de l'appareil : 90 jours sans réutilisation ; à la déconnexion (sauf verrouillage ci-dessous), le téléphone cesse de recevoir les notifications du compte\n• Verrouillage par Face ID, Touch ID ou l'empreinte digitale : si l'option est activée, la déconnexion ne fait que verrouiller l'application pour le même compte. Restent sur le téléphone les jetons de session (stockage sécurisé), l'enregistrement pour les notifications (qui continuent d'arriver), la copie hors ligne de la licence, les QR d'entrée déjà obtenus (non renouvelés, valables 12 heures au plus) et les actions faites sans réseau en attente d'envoi (inscription à une compétition avec le nom du partenaire, par exemple). Ils sont effacés à la première de ces étapes : une déconnexion avec l'option désactivée, la connexion d'un autre compte sur le téléphone, ou la suppression du compte\n• Logs techniques : 12 mois\n• Journal des accès aux données de santé : 1 an, puis suppression automatique ; il ne contient que des identifiants techniques, la nature, la date et le point d'entrée de chaque accès, jamais le certificat ni ce qu'il contient, et subsiste après la suppression du compte jusqu'au terme de ce délai\n• Usage anonyme : 90 jours avec l'identifiant d'installation, puis statistiques agrégées sans identifiant pendant 25 mois\n• Sauvegardes de la base de données : 7 jours glissants\n• Journal des accès support : 1 an, puis suppression automatique ; l'adresse IP de l'intervenant est réduite à son réseau au bout de 90 jours\n• Journal des modifications faites par l'administration : 1 an, puis suppression automatique ; à la suppression du compte, les valeurs avant et après qui le concernent sont effacées immédiatement",
      },
      {
        heading: "Vos droits (RGPD)",
        body: "Vous disposez des droits d'accès, de rectification, d'effacement, de portabilité et d'opposition.\n• Exporter mes données : Réglages → Confidentialité et données → Exporter mes données (fichier JSON)\nL'export contient : votre profil (nom, prénom, e-mail, date de naissance, club, rôles, catégorie, classe d'âge, niveaux, classement, licence WDSF, dernière connexion, date de désactivation éventuelle, version des CGU acceptée et sa date) ; votre licence ; vos demandes de renouvellement de licence (statut, dates, motif de refus et commentaire de l'administrateur sans son identité, et pour chaque document son type, sa date de dépôt et les seules informations lues) ; votre preuve de licence (numéro saisi, statut, dates, motif de refus) ; vos inscriptions (statut, dossard, présence, paiement, nom du partenaire tel que saisi, épreuve), y compris comme partenaire (statut, dossard et épreuve uniquement) ; vos partenariats ; vos demandes de couple (envoyées : numéro de licence saisi, statut et dates, sans autre donnée du partenaire ; reçues : statut et dates, sans les données du demandeur) ; votre recherche de partenaire (profil, état des photos, messages envoyés, choix, blocages et signalements, sans les données des autres personnes) ; vos adhésions au club (club, saison, tarif, montant, moyen de règlement, statut, dates) ; vos résultats, y compris comme partenaire reconnu d'un couple (sans les noms des participants) ; vos réservations de places (avec le motif d'une libération) et vos équipes ; vos musiques proposées et propositions de correction (sans l'identité de l'administrateur) ; vos notifications et préférences ; vos signalements de bug ; vos appareils enregistrés (plateforme et dates) ; vos sessions de connexion (dates) ; les accès support à votre compte (date de début, motif, rôle de l'intervenant, date de fin — arrêt ou, à défaut, expiration au bout de 15 minutes —, sans son identité ni son adresse IP, avec les écritures faites pendant chaque session) ; les accès à vos données de santé (date, nature, ressource, point d'entrée et qualité de l'auteur, sans son identité ; l'export en cours apparaît dans le suivant) ; l'historique de l'accord parental (statut, dates, version des CGU, adresse masquée du représentant légal).\nNe sont pas inclus : votre mot de passe, la valeur des jetons, les fichiers déposés, ni le journal d'audit des administrateurs (journal de traçabilité contenant des données de tiers, communicable sur demande écrite à privacy@gabin-simond.fr après occultation des données de tiers), ni l'identité de l'auteur d'un accès support ou d'un accès à vos données de santé.\n• Supprimer mon compte : Réglages → Confidentialité et données → Supprimer mon compte (irréversible ; la licence fédérale, propriété de la FFD, est détachée et marquée comme libérée : la rattacher de nouveau à un compte demande une vérification de votre attestation de licence)\nPour toute autre demande : privacy@gabin-simond.fr. Vous pouvez saisir la CNIL (cnil.fr) si vous estimez vos droits non respectés.",
      },
      {
        heading: "Sécurité",
        body: "Mots de passe hachés (bcrypt), jetons stockés hachés côté serveur et dans l'enclave sécurisée du téléphone (Keychain/Keystore) côté client, chiffrement TLS en transit, secrets gérés via Azure Key Vault.",
      },
      {
        heading: "Sous-traitants",
        body: "• Microsoft Azure — hébergement (Union européenne)\n• Microsoft Azure AI — OCR du certificat et de l'attestation de licence, et synthèse vocale (Union européenne)\n• Google Wallet — uniquement si vous ajoutez le pass à Google Wallet\n• Expo (EAS) — distribution des mises à jour de l'application\n• Google Firebase — acheminement des notifications push\n• Sentry — télémétrie d'erreurs (données techniques uniquement)\n• HelloAsso — paiements des inscriptions\n• Resend — envoi des e-mails transactionnels\n• GitHub (États-Unis) — copie de vos signalements dans un dépôt privé, sans votre nom, votre e-mail ni l'identifiant de votre compte ; supprimée sur demande à privacy@gabin-simond.fr",
      },
      {
        heading: "Modifications de cette politique",
        body: "La date de dernière mise à jour figure en tête du texte. En cas de changement substantiel (nouvelles données ou finalités, nouveau sous-traitant, conservation allongée, transfert hors de l'Union européenne, exercice de vos droits ou contenu de l'export), un message vous le signale à l'ouverture de l'application, une seule fois par version, avec un lien vers ce texte. C'est une information, pas une nouvelle acceptation : « J'ai compris » ferme le message. La version dont vous avez pris connaissance est enregistrée avec votre compte et figure dans votre export.",
      },
    ],
  },
};
