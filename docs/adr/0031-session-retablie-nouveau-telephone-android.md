# ADR-0031: Session rétablie sur un nouveau téléphone Android

**Date**: 2027-01-01
**Status**: accepted
**Deciders**: équipe FFD-Connect (#1557)

## Context

À partir d'avril 2027, Google Play demande à toute app avec connexion, même facultative, de rétablir la session quand une personne passe sur un nouveau téléphone Android ([exigence](https://support.google.com/googleplay/android-developer/answer/17492799), relue le 2027-01-01). Une app qui ne le fait pas peut perdre en visibilité et en possibilités de publication. L'exigence vise les téléphones et les tablettes. « Se connecter avec Google » ou une clé d'accès ne suffisent pas, car ils demandent un geste.

L'API attendue est [Restore Credentials](https://developer.android.com/identity/sign-in/restore-credentials) (Android 9 et plus). L'ancien téléphone crée une paire de clés gardée par les services Google Play. Android la copie sur le nouveau téléphone pendant sa configuration, par transfert direct ou depuis une sauvegarde chiffrée de bout en bout. Le nouveau téléphone signe un défi du serveur, au format WebAuthn.

Nos sessions reposent sur un refresh token de 30 jours, renouvelé à chaque usage et rattaché à une famille (ADR-0006). Une déconnexion, un mot de passe réinitialisé, un compte désactivé ou un jeton rejoué révoquent la famille.

## Decision

**Une clé de restauration vaut exactement ce que vaut la session qui l'a créée.** Le serveur enregistre la clé publique avec la famille de refresh tokens de cette session (table `RestoreKey`). Il n'ouvre une session au nouveau téléphone que si cette famille a encore un jeton vivant et si le compte est actif, vérifiés sous le verrou de l'utilisateur.

Aucune révocation existante ou future n'a donc à connaître les clés de restauration : ce qui met fin à la session met fin à la clé.

### Serveur

| Route                                    | Accès                        | Rôle                                                    |
| ---------------------------------------- | ---------------------------- | ------------------------------------------------------- |
| `POST /auth/restore-key/options`         | connecté, hors accès support | options de création de la clé                           |
| `POST /auth/restore-key`                 | connecté, hors accès support | enregistre la clé, une par session                      |
| `POST /auth/restore-key/forget`          | refresh token                | oublie la clé (déconnexion avec biométrie)              |
| `POST /auth/restore-key/session/options` | public, limité par adresse   | défi à signer                                           |
| `POST /auth/restore-key/session`         | public, limité par adresse   | vérifie la signature, ouvre une session avec sa famille |

- **Vérification** par la bibliothèque `@simplewebauthn/server`, pas par du code maison.
- **Origine** : seule l'app signée par un certificat de `RESTORE_KEY_ANDROID_CERTS` est acceptée. Sans cette variable, la fonction est éteinte.
- **Défi sans stockage** : daté et signé par le serveur, valable 5 minutes, lié à son usage (créer une clé pour tel compte, ou ouvrir une session). Une requête anonyme n'écrit donc rien en base.
- **Pas de rejeu** : la clé retient la date du dernier défi accepté. Ce défi et les plus anciens sont refusés.
- **Vol de jeton** : chaque session rétablie retient la première famille dont elle descend (`RefreshToken.lineageId`). Si un jeton est rejoué (ADR-0006), toute cette lignée est révoquée, pas seulement une famille. Sans cela, un voleur pourrait créer une clé et survivre à la détection, car rien ne prouve au serveur que la clé vient vraiment de Google Play.
- **Données transmises à Google** : l'identifiant interne du compte et le nom de l'app. Ni nom, ni adresse e-mail.
- **Refus** : 400 quand il faut recommencer avec un nouveau défi, 401 quand la clé est finie et que l'app doit l'effacer.

### App

- Un module Expo local appelle l'API Android : aucune bibliothèque React Native ne la couvre.
- La clé est créée après une connexion, ou au lancement si la session n'en a pas. La sauvegarde chiffrée est essayée d'abord, puis le transfert direct seul si le téléphone ne la permet pas.
- Au lancement sans session, l'app cherche d'abord une clé **sur le téléphone** avec un défi local : sans clé, l'écran de connexion s'affiche sans attendre le serveur.
- Une déconnexion efface la clé du téléphone, même hors réseau, et la rend inutilisable sur le serveur. Avec le déverrouillage biométrique, la session reste vivante : l'app demande alors au serveur d'oublier la clé. Hors réseau, cette demande n'est pas rejouée : seule la copie du téléphone est effacée, et une clé déjà transférée servirait encore tant que la session vit.

## Alternatives Considered

### Alternative 1: Copier le refresh token (`largeBlob` ou Block Store)

- **Pros**: presque rien à écrire côté serveur
- **Cons**: un jeton au porteur voyage ; deux téléphones partagent la même famille, et la détection de rejeu de l'ADR-0006 fermerait les deux sessions
- **Why not**: incompatible avec la rotation des jetons, et déconseillé par Google quand le serveur peut vérifier une signature

### Alternative 2: Une durée de vie propre à la clé

- **Pros**: session rétablie même si l'ancien téléphone s'est déconnecté juste avant, ou après 30 jours sans usage
- **Cons**: chaque révocation devrait aussi penser aux clés ; un oubli rouvrirait un compte fermé
- **Why not**: aucune session ne doit revenir après une déconnexion (#1557)

### Alternative 3: Restaurer en arrière-plan (`BackupAgent`)

- **Pros**: connecté avant même la première ouverture, donc notifications immédiates
- **Cons**: appels réseau et stockage des jetons à réécrire en Kotlin, hors de l'app React Native ; réveille le serveur pendant la configuration du téléphone
- **Why not**: la restauration à la première ouverture remplit l'exigence. À reprendre si Google la juge insuffisante

## Consequences

### Positive

- Changer de téléphone Android ne demande plus de se reconnecter
- Le nouveau téléphone a sa propre session : s'y déconnecter ne touche pas l'ancien
- La vérification WebAuthn est prête si l'app propose un jour des clés d'accès

### Negative

- Une dépendance de plus dans l'authentification, à suivre
- Le certificat de signature doit être renseigné sur chaque serveur, et le rester si Google Play le renouvelle

### Risks

- **Un téléphone déverrouillé volé** peut être transféré avec sa session : même exposition que l'app déjà ouverte. Réinitialiser le mot de passe ferme les deux.
- **Ancien téléphone sans usage depuis plus de 30 jours** : la session est finie, l'écran de connexion s'affiche.
- **Essai réel** : il faut deux appareils ou le transfert simulé d'Android Studio. À faire sur une bêta avant avril 2027.
