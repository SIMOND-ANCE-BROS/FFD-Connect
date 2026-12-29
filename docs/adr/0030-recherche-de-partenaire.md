# ADR-0030: Recherche de partenaire entre licenciés adultes

**Date**: 2026-12-28
**Status**: accepted
**Deciders**: Gabin SIMOND (issue #8)

## Context

Un danseur sans partenaire n'a aujourd'hui aucun moyen d'en trouver un dans l'application. Une recherche avec photos et messages met en relation des personnes qui ne se connaissent pas. Une partie des licenciés sont mineurs, et les magasins d'applications exigent un filtre, un signalement suivi et un blocage dès que des personnes s'écrivent.

## Decision

1. **Adultes seulement.** L'accès demande une licence valide et une majorité prouvée. La date de naissance du numéro de licence, celle du compte et la catégorie d'âge doivent toutes concorder : une seule qui dit « mineur » suffit à refuser, et un âge inconnu n'est jamais lu comme adulte. La règle est relue à chaque appel, pour les deux personnes (`partner-search-eligibility.ts`).
2. **Volontaire et réciproque.** Seuls les danseurs qui ont créé un profil visible voient les autres. Une discussion ne s'ouvre qu'après un choix des deux côtés, et un choix non partagé n'est jamais révélé.
3. **Le moins d'informations possible.** Les autres voient le prénom, l'initiale du nom, la région, la taille et le niveau. L'identifiant du compte, le club et l'âge ne sont pas transmis.
4. **Aucune photo visible sans accord humain.** Chaque photo attend une décision dans le back-office. Le serveur n'accepte que du JPEG et en retire la position et les autres informations cachées. Les photos restent dans le stockage privé et passent par un flux authentifié.
5. **Quitter n'efface pas les preuves.** Une discussion quittée disparaît pour celui qui part et reste lisible 30 jours pour l'autre, qui peut encore signaler. Un signalement copie les 30 derniers messages ; un modérateur ne lit jamais la discussion elle-même, et chaque consultation est tracée.
6. **Une suspension** ne retire que l'accès à la recherche de partenaire et survit à la suppression du profil.
7. **Durées** : discussion effacée un an après le dernier message, profil passé proposé de nouveau après 30 jours, signalement traité effacé après un an, fichier d'une photo refusée effacé aussitôt. Tout disparaît avec le compte.

## Alternatives Considered

### Alternative 1: Petites annonces sans discussion

- **Pros**: rien à modérer entre deux personnes.
- **Cons**: oblige à publier un moyen de contact.
- **Why not**: expose davantage que des messages dans l'application.

### Alternative 2: Service de messagerie externe

- **Pros**: temps réel et modération fournis.
- **Cons**: coût, nouveau sous-traitant pour des messages privés.
- **Why not**: le volume attendu ne le justifie pas.

### Alternative 3: Publier les photos, puis les retirer sur signalement

- **Pros**: aucune attente pour le danseur.
- **Why not**: une photo d'enfant ou déplacée serait visible avant toute vérification.

## Consequences

### Positive

- Un danseur trouve un partenaire sans donner son numéro.
- Les règles des magasins (filtre, signalement, blocage) sont remplies.

### Negative

- Un administrateur doit suivre la file des photos et des signalements.
- Les messages ne sont pas en temps réel : l'écran se met à jour quand il est ouvert et par notification.

### Risks

- Avec `BETA_AUTO_LICENSE=true` (staging seulement, ADR-0027), le numéro de licence n'est pas vérifié : l'âge repose alors sur ce que la personne a saisi. En production, la licence est prouvée avant d'être rattachée.
- Le filtre de mots est volontairement court ; le signalement reste la vraie protection.
