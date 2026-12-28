# ADR-0028: Les stages du calendrier fédéral dans une table à part

**Date**: 2026-12-25
**Status**: accepted
**Deciders**: équipe FFD-Connect

## Context

Le calendrier de la fédération publie des stages à côté des compétitions (#1344). La synchronisation ne lisait que les compétitions. Un stage n'a ni épreuves, ni inscription, ni résultat : seulement un titre, des dates, une ville, un organisateur et un lien.

La table `Competition` est lue partout : listes, inscriptions, résultats, statistiques, rappels, badge d'entrée, back-office. Les applications déjà installées affichent tout ce que `GET /competitions` renvoie.

## Decision

Un stage est un modèle Prisma `Workshop`, dans sa propre table, sans relation avec `Competition`.

- `WorkshopSyncService` lit la catégorie des stages après les compétitions, avec le même client HTTP (`FfdApiClient`).
- `GET /workshops`, public, renvoie les stages à venir, 100 au plus.
- L'app les montre dans l'onglet « Stages » de l'écran Événements, à côté de « FFD » et « WDSF ».

## Alternatives Considered

### Alternative 1: Une colonne « nature » sur `Competition`

- **Pros**: une seule synchronisation, une seule liste, le même écran de détail
- **Cons**: chaque lecture de `Competition` doit exclure les stages ; en oublier une affiche un stage avec des épreuves déduites à tort, ou ouvre une inscription
- **Why not**: les applications déjà installées ne connaissent pas cette nature et montreraient les stages comme des compétitions

### Alternative 2: Lire le calendrier à la demande, sans rien stocker

- **Pros**: aucune table
- **Cons**: l'écran dépend de la disponibilité du site fédéral à chaque ouverture
- **Why not**: les compétitions sont déjà stockées pour cette raison

## Consequences

### Positive

- Aucune lecture existante de `Competition` ne change, et un stage ne peut pas recevoir d'inscription ni de résultat
- Migration additive, sans effet sur les anciennes versions de l'app

### Negative

- Une seconde table et une seconde synchronisation à entretenir
- Compétitions et stages ne se mélangent pas dans une même liste chronologique

### Risks

- Si l'inscription aux stages est ouverte un jour, elle demandera son propre modèle : hors périmètre de cette décision

## Mise à jour du 27/12/2026 (#1443) : tous les événements, pas seulement les stages

La décision tient : une table à part, sans relation avec `Competition`. Son contenu s'élargit.

- `WorkshopSyncService` lit tout le calendrier (danses latines et standards), puis en retire ce que la catégorie des compétitions liste, y compris une compétition annoncée une seconde fois sous un autre type (même titre, même date, même ville). La table garde son nom, `Workshop`, pour rester sur une migration additive ; une colonne `type` porte le type donné par le calendrier.
- `GET /federal-events` renvoie tous ces événements avec leur type. `GET /workshops` ne renvoie que les stages, pour l'onglet « Stages » des applications déjà installées.
- L'onglet s'appelle « Événements » et propose une puce par type présent. Aucun type n'est écrit dans le code.
- Si la liste des compétitions à venir est vide ou incomplète, la copie s'arrête : sans elle, les compétitions passeraient pour d'autres événements.
- Une compétition que la fédération publie hors de la catégorie « Compétitions » (tournoi de proximité, par exemple) reste dans l'onglet « Événements », avec son type. La faire passer dans `Competition` lui donnerait des épreuves déduites et ouvrirait une inscription que rien ne confirme.
