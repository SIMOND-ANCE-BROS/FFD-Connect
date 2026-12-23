# ADR-0027: Preuve de licence avant tout rattachement à un compte

**Date**: 2026-12-23
**Status**: proposed
**Deciders**: Gabin SIMOND (issue #987)

## Context

`POST /auth/register` rattachait la licence dont le numéro était saisi au compte créé. Ce numéro n'est pas un secret : il est imprimé sur les listes de départ et connu du club et des partenaires. Le premier inscrit obtenait donc la licence d'autrui, avec son QR d'entrée et sa date de naissance, et le vrai titulaire se voyait refuser l'inscription (409). Seules les licences libérées par la suppression d'un compte étaient protégées (#897).

Contraintes :

- La fédération ne nous donne aujourd'hui aucune API qui dise à qui appartient une licence.
- Une partie des licenciés sont mineurs ; une attestation porte un nom et une date de naissance.
- Les testeurs de la bêta n'ont pas tous une licence réelle.
- Les anciennes versions de l'app restent servies.

## Decision

1. **L'inscription ne rattache plus de licence.** Le compte est créé avec une demande (`LicenseClaim`) en attente de preuve, sans licence, club ni discipline. La réponse ne dit rien de la licence ni de son titulaire.
2. **La preuve est l'attestation de licence de la fédération**, en photo, avec le numéro (`POST /licenses/claim`).
3. **Lecture automatique, dans un seul sens.** Si le document contient le mot « licence », le numéro exact, le nom et le prénom du compte, et si aucun compte n'a jamais eu la licence, elle est rattachée aussitôt et le fichier n'est jamais écrit. La lecture automatique ne refuse jamais.
4. **Tous les autres cas sont décidés par un administrateur** dans le back-office (« Preuves de licence ») : lecture incomplète, licence détenue par un autre compte, licence libérée. Reprendre une licence détenue demande une confirmation explicite ; son précédent détenteur est prévenu.
5. **Conservation minimale** : le fichier est effacé dès la décision, et au bout de 90 jours sans décision.
6. **Exception de la bêta** : avec `BETA_AUTO_LICENSE=true` (staging seulement), une licence inconnue ou jamais détenue est encore rattachée à l'inscription. Une licence détenue ou libérée ne l'est jamais.
7. **Anciennes versions de l'app** : elles n'envoient pas `canProveLicence` et n'ont pas d'écran pour déposer l'attestation. Pour une licence détenue ou libérée, elles gardent le refus 409.

## Alternatives Considered

### Alternative 1: Demander la date de naissance

- **Pros**: aucun document à déposer.
- **Cons**: le numéro de licence fédéral contient la date de naissance.
- **Why not**: ne prouve rien de plus que le numéro.

### Alternative 2: Faire valider par le club

- **Pros**: le club connaît ses licenciés.
- **Cons**: suppose que chaque club utilise l'app ; montre au club des demandes de personnes qui ne sont pas les siennes.
- **Why not**: bloquerait l'inscription des licenciés dont le club n'est pas présent. Reste possible plus tard, en complément.

### Alternative 3: Toujours faire décider un administrateur

- **Pros**: aucune confiance accordée à une image, qui peut être falsifiée.
- **Cons**: chaque inscription attend une personne.
- **Why not**: une licence jamais détenue est le cas courant et le moins risqué ; une erreur s'y corrige par une demande du vrai titulaire.

### Alternative 4: Interroger la fédération

- **Pros**: seule source qui fasse foi.
- **Why not**: aucun accès aujourd'hui. Si une API s'ouvre, elle remplacera la lecture de l'attestation.

## Consequences

### Positive

- Connaître un numéro de licence ne suffit plus à l'obtenir.
- Le vrai titulaire a un recours dans l'app, sans écrire au support.

### Negative

- Une étape de plus après l'inscription : sans licence, pas de QR d'entrée ni d'inscription qui en dépend.
- Une attestation falsifiée au bon nom peut passer la lecture automatique pour une licence jamais détenue. Le vrai titulaire peut alors la reprendre auprès d'un administrateur.
- Chaque dépôt déclenche une lecture Azure AI (déjà utilisée pour les renouvellements), limitée à 5 par minute et par compte.

### Risks

- Des demandes qui restent sans décision : l'administrateur est notifié à chaque dépôt, et le back-office en affiche le nombre.
