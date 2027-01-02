# Variables d'environnement — Backend

Ce document liste les variables d'environnement du backend FFD-Connect.

**Source de vérité :** `apps/backend/src/config/env.validation.ts`. Un modèle
complet est disponible dans `apps/backend/.env.example`.

## Validation au démarrage

Les variables sont validées au boot par `env.validation.ts` (class-validator +
NestJS `ConfigModule`). Si une variable requise manque ou est mal typée,
**l'application refuse de démarrer** avec une erreur explicite.

Deux variables seulement sont **requises**. Toutes les autres sont optionnelles :
soit elles ont une valeur par défaut, soit la fonctionnalité associée est
désactivée en leur absence.

> Ne pas lire `process.env` directement dans le code — utiliser `ConfigService`
> (NestJS). Voir `CLAUDE.md`.

## Requis

| Variable       | Type   | Rôle                                                                 |
| -------------- | ------ | -------------------------------------------------------------------- |
| `DATABASE_URL` | string | URL de connexion PostgreSQL (`postgresql://user:pass@host:port/db`). |
| `JWT_SECRET`   | string | Clé de signature des JWT. **Minimum 32 caractères** (validé).        |

Génération d'un secret : `openssl rand -base64 32`. Une clé distincte par
environnement, jamais commitée.

## Serveur

| Variable       | Défaut        | Rôle                                                                                                                                                                             |
| -------------- | ------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `NODE_ENV`     | `development` | `development` \| `production` \| `test`.                                                                                                                                         |
| `PORT`         | `3000`        | Port d'écoute HTTP.                                                                                                                                                              |
| `APP_URL`      | —             | URL publique de l'API (pages de retour HelloAsso `/api/v1/payment/return/…`).                                                                                                    |
| `FRONTEND_URL` | —             | URL du site web servant `/reset-password` (liens des emails de réinitialisation de mot de passe et d'invitation). Voir `docs/exploitation/reinitialisation-mot-de-passe-web.md`. |

## CORS

| Variable       | Défaut | Rôle                                            |
| -------------- | ------ | ----------------------------------------------- |
| `CORS_ORIGINS` | —      | Origines autorisées, séparées par des virgules. |

> **Obligatoire en production.** Si `CORS_ORIGINS` est absent lorsque
> `NODE_ENV=production`, l'application quitte sur une erreur fatale (voir
> `src/main.ts`). Ne jamais utiliser `*`.

## Proxy et limitation de débit

| Variable           | Défaut                                  | Rôle                                                                                        |
| ------------------ | --------------------------------------- | ------------------------------------------------------------------------------------------- |
| `TRUST_PROXY_HOPS` | `1` si `NODE_ENV=production`, sinon `0` | Nombre de proxys de confiance devant le backend (réglage Express `trust proxy`), de 0 à 10. |

> Derrière Azure Container Apps, seul l'ingress (Envoy) est devant le backend :
> `1` est la bonne valeur, inutile de la poser. Express prend alors l'adresse
> ajoutée par l'ingress à `X-Forwarded-For` comme IP du client (`req.ip`), ce
> qui sert de clé à la limitation de débit des routes publiques. Ne jamais
> « faire confiance à tous les sauts » : le client écrit lui-même l'en-tête et
> pourrait choisir son IP. À augmenter seulement si un autre proxy (CDN, Front
> Door) est ajouté devant l'ingress (#182).

## Redis

| Variable         | Défaut      | Rôle                                      |
| ---------------- | ----------- | ----------------------------------------- |
| `REDIS_HOST`     | `localhost` | Hôte Redis.                               |
| `REDIS_PORT`     | `6379`      | Port Redis.                               |
| `REDIS_PASSWORD` | —           | Mot de passe Redis (si authentification). |

## API FFD

Intégration avec l'API de la Fédération Française de Danse (compétitions).

| Variable             | Défaut | Rôle                                      |
| -------------------- | ------ | ----------------------------------------- |
| `FFD_API_BASE_URL`   | —      | URL de base de l'API FFD.                 |
| `FFD_API_PATH`       | —      | Chemin de l'endpoint (actions fédérales). |
| `FFD_API_PASSWORD`   | —      | Extranet d'essai seulement (voir après).  |
| `FFD_LINK_SECRET`    | —      | Extranet d'essai seulement (voir après).  |
| `FFD_DANCE_FAMILIES` | —      | Familles de danses à récupérer.           |
| `FFD_EVENT_CATEGORY` | —      | Catégorie d'événements à filtrer.         |
| `FFD_ITEMS_PER_PAGE` | `100`  | Nombre d'éléments par page.               |

`FFD_API_PASSWORD` sert à lire le calendrier de l'extranet d'essai (données
inventées, dossier `extranet/` du dépôt danceresults) au lieu de celui de la FFD,
dont l'API publique ne demande rien. Il part en `Authorization: Basic`, vers
l'origine de `FFD_API_BASE_URL` seulement. À n'utiliser que sur une base de test :
les compétitions inventées s'y mêleraient sinon aux vraies.

`FFD_LINK_SECRET` (32 caractères au moins), avec `FFD_API_PASSWORD`, relie l'app à
cet extranet (#1346) :

- une inscription ou un retrait dans l'app part d'abord dans l'extranet, qui
  décide ; son refus est affiché tel quel et rien n'est enregistré ;
- l'extranet prévient par `POST /api/v1/federation/changes`, avec ce secret en
  `Authorization: Bearer`. L'avis ne contient aucune donnée : l'app vient lire le
  calendrier, les inscriptions ou les résultats. Rien n'est relevé à intervalle
  régulier, le serveur dort donc quand personne ne s'en sert ;
- seules les inscriptions des danseurs qui ont un compte sont recopiées.

Sans ce secret, la route répond 404 et rien ne change. Le lien refuse toute adresse
en `ffdanse.fr` : écrire chez la fédération demande son accord écrit. Ne jamais le
poser sur la bêta ni en production. L'app construite pour l'essai porte
`EXPO_PUBLIC_TRIAL_LINK=1`, qui adapte le message affiché sur les compétitions.

## Observabilité

| Variable             | Défaut | Rôle                                                                                                           |
| -------------------- | ------ | -------------------------------------------------------------------------------------------------------------- |
| `SENTRY_DSN`         | —      | DSN Sentry. **Absent → tracking des erreurs désactivé.**                                                       |
| `SENTRY_ENVIRONMENT` | —      | Sépare prod et staging dans Sentry (les deux ont `NODE_ENV=production`).                                       |
| `APP_VERSION`        | —      | SHA git du build, injecté par le pipeline de déploiement. Exposé par `/health` pour vérifier le build déployé. |

## Email (Resend)

| Variable            | Défaut | Rôle                                                  |
| ------------------- | ------ | ----------------------------------------------------- |
| `RESEND_API_KEY`    | —      | Clé API Resend (emails transactionnels).              |
| `RESEND_FROM_EMAIL` | —      | Adresse expéditrice (doit être vérifiée dans Resend). |

## Notifications push (Firebase)

| Variable                        | Défaut | Rôle                                                                                       |
| ------------------------------- | ------ | ------------------------------------------------------------------------------------------ |
| `FIREBASE_SERVICE_ACCOUNT_JSON` | —      | JSON complet du compte de service (injecté depuis Key Vault). **Forme utilisée en cloud.** |
| `FIREBASE_SERVICE_ACCOUNT_PATH` | —      | Chemin vers le fichier de compte de service. Repli pour le développement local.            |
| `FIREBASE_PROJECT_ID`           | —      | ID du projet Firebase.                                                                     |
| `FIREBASE_CLIENT_EMAIL`         | —      | Email du compte de service.                                                                |
| `FIREBASE_PRIVATE_KEY`          | —      | Clé privée du compte de service.                                                           |

Ordre de résolution des credentials par le backend
(`NotificationsService.onModuleInit`) : `FIREBASE_SERVICE_ACCOUNT_JSON`, puis
`FIREBASE_SERVICE_ACCOUNT_PATH`.

Credentials **absents OU invalides** → notifications en **mode mock** (le service
log l'envoi, sans jamais journaliser le token de l'appareil, et ne crashe pas).
« Invalides » couvre aussi bien un JSON illisible ou incomplet qu'une clé privée
malformée ou un fichier de clé introuvable : `cert()` lève dans ces cas, et
l'exception est rattrapée. C'est délibéré et non négociable — une exception
remontée ferait échouer l'init du module NestJS, donc le démarrage du conteneur.
Sur une **rotation de secret sans redéploiement**, il n'existe aucune révision à
rollbacker (déploiement single-revision) et le backend, à `minReplicas=0`,
crash-looperait à chaque réveil. Le symptôme d'un secret cassé est donc
« plus de push » (log `ERROR Failed to initialize Firebase Admin`), jamais
« plus d'API ». Le message du parseur JSON n'est jamais journalisé : il
recopierait une fenêtre du texte source, donc potentiellement un fragment de la
clé privée, dans Log Analytics.

Sur Azure Container Apps il n'y a pas de système de fichiers où déposer une clé :
seul `FIREBASE_SERVICE_ACCOUNT_JSON` est utilisable (référence Key Vault +
managed identity). `FIREBASE_PROJECT_ID` / `FIREBASE_CLIENT_EMAIL` /
`FIREBASE_PRIVATE_KEY` sont validées mais **pas encore lues** par le service.

## WDSF (World DanceSport Federation)

Vérification des licences athlètes, calendrier international et classements
(v2 uniquement pour ces deux derniers : sans `WDSF_API_KEY`, l'onglet
« International » est indiqué indisponible). L'API v2 est utilisée en priorité dès que
`WDSF_API_KEY` est défini ; l'API v1 (Basic Auth) ne sert qu'en repli quand la v2
renvoie 404, ou seule si aucun token v2 n'est configuré. La WDSF retire la v1 deux
ans après la sortie de la v2 (annonce de décembre 2026). Voir `.env.example`.

| Variable           | Défaut                                       | Rôle                                                                                                                |
| ------------------ | -------------------------------------------- | ------------------------------------------------------------------------------------------------------------------- |
| `WDSF_API_KEY`     | —                                            | Token API v2 (header `X-WDSF-API-KEY`), voie principale.                                                            |
| `WDSF_USERNAME`    | —                                            | Identifiant Basic Auth (API v1, fallback).                                                                          |
| `WDSF_PASSWORD`    | —                                            | Mot de passe Basic Auth (API v1).                                                                                   |
| `WDSF_API_V1_URL`  | `https://services.worlddancesport.org/api/1` | URL de l'API v1 (vide = défaut).                                                                                    |
| `WDSF_API_V2_URL`  | `https://api.wdsf.org/api/2`                 | URL de l'API v2 (vide = défaut).                                                                                    |
| `WDSF_HIDDEN_MINS` | —                                            | Numéros MIN (séparés par des virgules) des danseurs à ne pas nommer dans les classements WDSF (droit d'opposition). |

`WDSF_HIDDEN_MINS` désigne des personnes : c'est une donnée personnelle, à
stocker comme un secret (Key Vault), jamais en clair dans la configuration ni
dans une issue. Pour traiter une opposition : retrouver le numéro MIN de la
personne sur son profil WDSF, l'ajouter à la liste, redémarrer la révision, puis
vérifier qu'un de ses classements affiche « Nom masqué ». Une liste mal formée
empêche le démarrage.

## GitHub (signalements de l'application)

Les signalements envoyés depuis l'application sont recopiés en issues dans un
dépôt GitHub **privé**, jamais dans le dépôt public. Le backend vérifie avant
chaque envoi que le dépôt est privé et n'envoie rien sinon (#1390). Sans ces
trois variables, les signalements restent seulement en base.

| Variable       | Défaut | Rôle                                                                                                       |
| -------------- | ------ | ---------------------------------------------------------------------------------------------------------- |
| `GITHUB_TOKEN` | —      | Jeton « fine-grained » limité à ce dépôt, permission « Issues : lecture et écriture ». Secret (Key Vault). |
| `GITHUB_OWNER` | —      | Propriétaire du dépôt.                                                                                     |
| `GITHUB_REPO`  | —      | Nom du dépôt privé qui reçoit les signalements.                                                            |

## Paiement (HelloAsso)

Voir ADR-0022 : les notifications ne sont jamais crues, le paiement est relu sur l'API HelloAsso avec les identifiants du club.

| Variable                       | Défaut                      | Rôle                                                                                                                                                                                                                                                                                    |
| ------------------------------ | --------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `HELLOASSO_API_URL`            | `https://api.helloasso.com` | Hôte de l'API HelloAsso (jeton `/oauth2/token`, API `/v5`). Seules valeurs acceptées : `https://api.helloasso.com` ou `https://api.helloasso-sandbox.com` (staging de test).                                                                                                            |
| `HELLOASSO_SIGNATURE_KEY`      | —                           | `signatureKey` d'une URL de notification **partenaire** HelloAsso. Présente ⇒ toute notification sans en-tête `x-ha-signature` valide est rejetée (401). À laisser vide avec des comptes association : HelloAsso ne les signe pas.                                                      |
| `HELLOASSO_WEBHOOK_SECRET`     | —                           | **Obsolète (#404), ignorée** : HelloAsso n'a jamais envoyé l'en-tête qu'elle vérifiait. Avertissement au démarrage si elle est définie ; à retirer des environnements.                                                                                                                  |
| `SEAT_REHOLD_COOLDOWN_MINUTES` | `30`                        | Délai (minutes, de 0 à 1440) avant qu'un utilisateur puisse réserver de nouveau une place qu'il a laissée expirer sans payer (#455) : 409 entre-temps, la place reste ouverte aux autres. `0` désactive le délai. Un paiement tardif reçu (remboursement dû) ne déclenche pas le délai. |

## Chiffrement des secrets tiers au repos (#389)

| Variable                          | Défaut | Rôle                                                                                                                                                                                                                                                               |
| --------------------------------- | ------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `SECRETS_ENCRYPTION_KEY`          | —      | Clé AES-256-GCM (32 octets en base64, `openssl rand -base64 32`) qui chiffre en base le secret HelloAsso des clubs. **Absente → chiffrement désactivé** : secrets écrits et lus en clair, avertissement au démarrage. Présente mais mal formée → démarrage refusé. |
| `SECRETS_ENCRYPTION_KEY_PREVIOUS` | —      | Clé précédente pendant une rotation : sert uniquement à déchiffrer, les valeurs qu'elle ouvre sont rechiffrées avec la clé courante.                                                                                                                               |

Création, câblage Key Vault et rotation : [runbook](../exploitation/chiffrement-secrets-clubs.md). **Ne jamais retirer une clé tant que des valeurs chiffrées avec elle existent en base** : les clubs concernés apparaîtraient comme « HelloAsso non connecté ».

## QR de licence signé (#168)

| Variable            | Défaut | Rôle                                                                                                                                                                                                                                             |
| ------------------- | ------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `QR_SIGNING_SECRET` | —      | Clé HMAC-SHA256 des QR de licence (≥ 32 caractères, sinon ignorée). **Absent → QR non signés et non vérifiés** (équivalent au mode `off`), le backend démarre quand même. Changer la clé invalide tous les QR déjà émis (passes Wallet compris). |
| `QR_SIGNATURE_MODE` | `warn` | Vérification au check-in : `off` (aucune), `warn` (QR non signé, falsifié ou expiré accepté mais signalé au staff), `enforce` (refusé).                                                                                                          |

Précisions :

- La clé est lue après suppression des espaces en début et fin (`.trim()`). Tout autre générateur de QR (passe Wallet) doit utiliser la même valeur nettoyée.
- Le QR est valable jusqu'à la fin du jour d'expiration de la licence, **à l'heure de Paris**.
- **`enforce` exige un `QR_SIGNING_SECRET` d'au moins 32 caractères** : sans lui, le backend refuse de démarrer (erreur explicite) au lieu de refuser silencieusement tous les check-ins. `off` et `warn` sans secret démarrent normalement (mode `off` de fait).
- Le QR v2 (#466) lie aussi l'identifiant interne de la licence : un QR émis avant un changement de numéro est signalé (`warn`) ou refusé (`enforce`), et un QR lié au seul numéro (v1, non signé) est refusé pour un numéro retiré. Les QR v1 restent acceptés jusqu'à leur expiration. Formats et transition : [runbook](../exploitation/qr-licence-signe.md).
- **Avant de passer en `enforce`**, chaque utilisateur doit avoir mis à jour l'app **et rouvert sa licence en ligne** au moins une fois : le QR signé n'est mis en cache (E-Licence hors ligne) qu'à ce moment-là. Sinon il présentera encore l'ancien QR non signé, refusé en `enforce`. Rester en `warn` pendant la transition et surveiller les avertissements « QR non vérifié » au check-in.

## QR d'entrée tournant vérifiable hors ligne (#24)

Décision et format : [ADR-0024](../adr/0024-qr-entree-tournant-hors-ligne.md). Les deux variables sont optionnelles : sans clé, l'app garde le QR statique et le backend démarre.

| Variable                       | Défaut | Rôle                                                                                                                                                                                                                                                                                                        |
| ------------------------------ | ------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `ENTRY_QR_SIGNING_KEY`         | —      | Clé privée **Ed25519**, PEM PKCS#8 (`openssl genpkey -algorithm ed25519`), `\n` littéraux acceptés. Signe les lots de QR tournants (`GET /licenses/my/entry-qr`). Absente → fonctionnalité désactivée (404 sur le lot). Posée mais invalide → ignorée hors production, **refus de démarrer en production**. |
| `ENTRY_QR_RETIRED_PUBLIC_KEYS` | —      | Clés publiques brutes (base64url, séparées par des virgules) des clés précédentes : encore acceptées et publiées aux scanners (`GET /licenses/entry-qr/keys`).                                                                                                                                              |

Précisions :

- Le QR tournant est vérifié dès qu'une clé est posée, **même sans `QR_SIGNING_SECRET`** ; `QR_SIGNATURE_MODE` décide du refus : un QR périmé (`STALE`) ou falsifié est signalé en `warn`, refusé en `enforce`, accepté en `off` (avertissement au démarrage si une clé est posée avec `off`).
- **Rotation** : générer la nouvelle clé, mettre l'ancienne clé **publique** dans `ENTRY_QR_RETIRED_PUBLIC_KEYS`, déployer, puis la retirer **au moins 12 h plus tard** (durée d'un lot). Les scanners doivent rouvrir l'écran de scan en ligne pour télécharger la nouvelle clé ; une clé en cache n'est plus utilisée après 7 jours sans réseau.
- **Clé compromise** : la **retirer de la configuration** — ne jamais la « retirer » au sens de `ENTRY_QR_RETIRED_PUBLIC_KEYS`, qui la garderait valide. Générer une nouvelle clé et redéployer : les lots signés par l'ancienne deviennent invalides en ligne aussitôt ; hors ligne, un scanner peut encore l'accepter jusqu'à 7 jours s'il ne retrouve pas le réseau, et un lot déjà téléchargé vaut jusqu'à 12 h (voir ADR-0024).
- La clé privée vit dans Key Vault comme les autres secrets runtime ; jamais dans le dépôt ni dans les logs (le backend ne journalise que la raison d'un rejet).

## Pass Apple Wallet de la licence (#162)

Les cinq variables sont nécessaires. Une seule absente ou invalide ⇒ **fonctionnalité désactivée** : le backend démarre, `appleWalletAvailable` vaut `false` dans la licence (`GET /users/me`, `GET /licenses/my`) et les routes du pass répondent 503. Le pass exige aussi un `QR_SIGNING_SECRET` valide : jamais de pass avec un QR non signé.

| Variable                    | Défaut | Rôle                                                                                               |
| --------------------------- | ------ | -------------------------------------------------------------------------------------------------- |
| `WALLET_APPLE_PASS_CERT`    | —      | Certificat de signature du Pass Type ID (PEM).                                                     |
| `WALLET_APPLE_PASS_KEY`     | —      | Clé privée de ce certificat (PEM, **non chiffrée**). Doit correspondre au certificat.              |
| `WALLET_APPLE_WWDR_CERT`    | —      | Certificat intermédiaire Apple WWDR **G4** (PEM).                                                  |
| `WALLET_APPLE_PASS_TYPE_ID` | —      | Identifiant du type de pass, de la forme `pass.<domaine inversé>` (doit être celui du certificat). |
| `WALLET_APPLE_TEAM_ID`      | —      | Team ID du compte développeur Apple (10 caractères majuscules/chiffres).                           |

Précisions :

- Contenus PEM complets (`-----BEGIN …-----` inclus). Une valeur sur une seule ligne avec des `\n` littéraux est acceptée.
- Au démarrage, le backend vérifie le format des identifiants, la lecture des PEM, la correspondance clé/certificat et l'expiration du certificat ; le motif d'une désactivation est journalisé **sans jamais le contenu des PEM**.
- Un échec de signature à l'exécution répond 503 et remonte dans Sentry (message expurgé des blocs PEM).
- Le certificat de pass expire (1 an) : le renouveler côté Apple puis mettre à jour les deux premières variables. Les pass déjà installés restent valides.
- Aucune requête planifiée : le pass est généré à la demande, sans web service de mise à jour (#167).
- Le lien de téléchargement remis à l'app vaut **5 minutes et 5 téléchargements au plus** (pas un seul : Firefox iOS et d'autres navigateurs récupèrent le fichier plusieurs fois avant de le passer à Wallet). Émettre un nouveau lien remplace le précédent et remet le compteur à zéro. Une requête `HEAD` ne décompte rien.

## Pass Google Wallet de la licence (#165)

Les deux variables sont nécessaires, avec un `QR_SIGNING_SECRET` valide. Une seule absente ou invalide ⇒ **fonctionnalité désactivée** : le backend démarre, `googleWalletAvailable` vaut `false` dans la licence et `POST /licenses/my/wallet/google` répond 503.

| Variable                             | Défaut | Rôle                                                                                                        |
| ------------------------------------ | ------ | ----------------------------------------------------------------------------------------------------------- |
| `WALLET_GOOGLE_ISSUER_ID`            | —      | Identifiant d'émetteur (console Google Wallet, page « API Google Wallet » ; pas l'identifiant de marchand). |
| `WALLET_GOOGLE_SERVICE_ACCOUNT_JSON` | —      | JSON complet de la clé du compte de service dédié (injecté depuis Key Vault).                               |

Précisions :

- **Majeurs seulement.** Contrairement au pass Apple, ce pass est enregistré sur les serveurs de Google. Pour un mineur ou une date de naissance inconnue, `googleWalletAvailable` vaut `false`, la route répond 403 et rien n'est envoyé à Google.
- Le compte de service n'a aucun rôle dans Google Cloud : il est invité comme « Developer » dans la console Google Wallet. Aucun des deux identifiants ne figure dans le dépôt ni dans les issues.
- À chaque ajout, le backend crée ou remplace le pass chez Google (identifiant stable par licence), puis signe le lien. L'échange entier est borné à 10 s, derrière le disjoncteur `google-wallet` ; un échec répond 503 et remonte dans Sentry sans donnée personnelle.
- Google a accordé l'accès en publication à l'émetteur le 29/12/2026 : tout compte Google peut ajouter le pass, sans rien changer au code ni aux variables. D'après la documentation de Google, la mention « [TEST ONLY] » (« [TESTS UNIQUEMENT] ») est aussi retirée des pass déjà créés. Un autre compte émetteur repartirait en mode démo : pass marqués, ajout réservé aux comptes de test.
- Mise en place sur Azure : [deploiement-azure.md](../exploitation/deploiement-azure.md), « Activer Google Wallet ».

### Session rétablie sur un nouveau téléphone Android (#1557)

Choix et sécurité : [ADR-0031](../adr/0031-session-retablie-nouveau-telephone-android.md). Sans `RESTORE_KEY_ANDROID_CERTS`, la fonction est éteinte (404) et l'app garde son écran de connexion habituel.

| Variable                    | Défaut                | Rôle                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| --------------------------- | --------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `RESTORE_KEY_ANDROID_CERTS` | —                     | Empreintes SHA-256 des certificats qui signent l'app, séparées par des virgules. Pour une app distribuée par Google Play : Play Console, « Protégé avec Play », « Protection Play Store », « Gérer la signature d'application Play », puis « Copier toutes les empreintes de certificat » en **SHA-256** (clé actuelle et clés précédentes, pas la clé d'importation). Sur la bêta, la valeur est posée à chaque déploiement par `deploy-backend.yml`. Ce n'est pas un secret : elle se lit dans l'app. Sur le serveur de production, n'y mettre que le certificat de l'app de production. |
| `RESTORE_KEY_RP_ID`         | `ffd.gabin-simond.fr` | Domaine auquel les clés sont liées. Le changer rend inutilisables toutes les clés déjà créées.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |

## Azure AI Vision (OCR licences)

| Variable                | Défaut | Rôle                                                                                                          |
| ----------------------- | ------ | ------------------------------------------------------------------------------------------------------------- |
| `AZURE_VISION_ENDPOINT` | —      | Endpoint Azure AI Vision. Exemple : `https://nom.cognitiveservices.azure.com`. **Absent → OCR en mode mock.** |

Auth par managed identity (aucune clé téléchargée).

## Azure AI Speech (TTS)

Synthèse vocale de l'application (annonces de compétition). Auth par managed
identity — aucune clé de service n'est stockée.

| Variable                   | Défaut               | Rôle                                                                                                          |
| -------------------------- | -------------------- | ------------------------------------------------------------------------------------------------------------- |
| `AZURE_SPEECH_ENDPOINT`    | —                    | Endpoint Azure AI Speech. Exemple : `https://nom.cognitiveservices.azure.com`. **Requis si synthèse active.** |
| `AZURE_SPEECH_VOICE`       | `fr-FR-DeniseNeural` | Voix neurale FR (Denise par défaut).                                                                          |
| `AZURE_SPEECH_RESOURCE_ID` | —                    | ARM resource id du compte Speech (optionnel). Utilisé pour l'auth Entra ID.                                   |

## Gemini (retiré)

La réécriture des annonces TTS par Gemini a été retirée : le client envoie
désormais des annonces rédigées en français, synthétisées telles quelles par
Azure. Le SDK `@google/genai` et la variable `GOOGLE_API_KEY` ont été supprimés
du backend (#216). La validation des variables n'interdit pas les variables
inconnues : un environnement qui la définit encore démarre normalement.

## Azure Blob Storage (uploads)

Stockage sans état des pistes audio et des certificats de licence.

| Variable                          | Défaut    | Rôle                                                                                                                   |
| --------------------------------- | --------- | ---------------------------------------------------------------------------------------------------------------------- |
| `AZURE_STORAGE_ACCOUNT_NAME`      | —         | Compte de stockage (managed identity), ou connection string. **Absent → blob désactivé (fallback local / mode test).** |
| `AZURE_STORAGE_CONTAINER`         | `tracks`  | Conteneur des pistes audio.                                                                                            |
| `AZURE_STORAGE_UPLOADS_CONTAINER` | `uploads` | Conteneur des documents de licence.                                                                                    |

## Flags

| Variable               | Défaut | Rôle                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| ---------------------- | ------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `ENABLE_IP_BLACKLIST`  | —      | `"true"` → active la liste noire **manuelle** d'IP : 403 si la clé Redis `blacklist:ip:<ip>` vaut `"true"` (posée à la main, avec un TTL). IP = `req.ip` via `TRUST_PROXY_HOPS`, **normalisée** avant lecture : IPv4 telle quelle (`blacklist:ip:203.0.113.7`), IPv6 ramenée à son préfixe /64 (`2001:db8:1:2::1` → `blacklist:ip:2001:db8:1:2::/64`), IPv4 mappée en IPv6 (`::ffff:203.0.113.7`) → IPv4 nue (`blacklist:ip:203.0.113.7`). Une clé posée avec l'IPv6 complète ne bloque rien, en silence. Exemple : `SET blacklist:ip:2001:db8:1:2::/64 true EX 86400`. Aucun blocage automatique. Désactivé par défaut. Les logs n'affichent que le réseau de l'IP (/24, /48 : [données personnelles dans les logs](../exploitation/donnees-personnelles-logs.md)). |
| `SEED_TEST_TRACKS`     | —      | `"true"` → seed de pistes métronome de test au démarrage. Staging/beta **uniquement**, jamais en production.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| `SEED_DELAY_SECONDS`   | `20`   | Délai (secondes) entre la première réponse de l'app et le lancement des seeds staging, pour qu'ils ne ralentissent ni le réveil ni les premières requêtes (#1176). Sans effet si `SEED_TEST_TRACKS` n'est pas `true`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| `BETA_AUTO_LICENSE`    | —      | `"true"` → un numéro de licence inconnu est auto-créé à l'inscription (voir ci-dessous). Staging **uniquement**, jamais en production.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| `BETA_TESTER_LICENSES` | —      | Numéros de licence des bêta-testeurs à pré-seeder, séparés par des virgules (`scripts/seed-beta-testers.ts`, si `SEED_TEST_TRACKS=true`). Hors du code car ils encodent la date de naissance. Vide → seed sauté. Staging **uniquement**.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |

### `BETA_AUTO_LICENSE` (staging uniquement)

Seule la valeur exacte `"true"` l'active ; absente ou toute autre valeur = comportement normal
(numéro inconnu → 404, licence rattachée sur preuve). Une fois activé, `POST /auth/register` crée à la volée, dans la même
transaction que le compte, une licence pour un numéro inconnu (catégorie « Non renseignée », club
fictif « Club bêta-test (licence auto-créée) », validité 1 an), afin que les bêta-testeurs puissent
s'inscrire sans que leur numéro ait été pré-seedé (`scripts/seed-beta-testers.ts`). Une
licence existante que personne n'a jamais eue est rattachée de la même façon. **C'est une exception
à la preuve de licence** (ADR-0027) : sans cette variable, l'inscription ne rattache jamais de
licence, elle demande l'attestation. Une licence déjà rattachée ou libérée par la suppression d'un
compte n'est jamais donnée à l'inscription, même avec la variable : il faut l'attestation et la
décision d'un administrateur. Licence expirée → 400.

La discipline d'un bêta-testeur est inconnue : licences pré-seedées et auto-créées portent la
catégorie « Non renseignée », qui n'est pas une discipline, et l'inscription laisse alors la
discipline du profil vide (#555). Seule une vraie discipline de licence (Latines, Standards,
10 danses) est recopiée dans le profil. Les licences bêta créées avant ce correctif portaient
« Ten Dance » : `scripts/seed-beta-testers.ts` les répare au démarrage du conteneur staging (licence
→ « Non renseignée », profil encore à « Ten Dance » → vide), en une seule passe.

La variable n'est pas gérée par Terraform (les Container Apps n'y sont qu'en `data`) : elle se pose
directement sur l'application staging, comme `SEED_TEST_TRACKS` :

```bash
az containerapp update -n backend-staging -g <rg> --set-env-vars BETA_AUTO_LICENSE=true
```

**Ne jamais la poser sur `backend-prod`.**

## Voir aussi

- `apps/backend/.env.example` — modèle à copier vers `.env`.
- `docs/exploitation/isolation-secrets-db.md` — gestion des secrets DB par
  environnement (Azure Key Vault + managed identity).
- `docs/exploitation/deploiement-azure.md` — injection des variables en
  production (Azure Container Apps).
