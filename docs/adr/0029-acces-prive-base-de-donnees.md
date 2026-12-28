# ADR-0029: Accès privé à la base de données de production

**Date**: 2026-12-28
**Status**: proposed
**Deciders**: à trancher par le propriétaire du projet (surcoût mensuel)

## Context

La base PostgreSQL accepte les connexions venant de l'ensemble des services Azure (#769). Le mot de passe, un compte par environnement et le chiffrement (`sslmode=require`) la protègent, mais pas le réseau : une identité volée suffirait, depuis n'importe quel abonnement Azure.

On ne peut pas filtrer sur les adresses sortantes de l'app. L'environnement Container Apps utilise le réseau créé par Azure, dont les adresses sont nombreuses et partagées avec d'autres clients.

Deux contraintes viennent de la documentation d'Azure :

- le réseau d'un environnement Container Apps se choisit à sa création. Pour le changer, il faut [recréer l'environnement](https://learn.microsoft.com/en-us/answers/questions/1493062/azure-container-app-without-load-balancer) et toutes ses apps ;
- un [point de terminaison privé](https://learn.microsoft.com/en-us/azure/postgresql/network/concepts-networking-private-link) s'ajoute à un serveur PostgreSQL en accès public. Un serveur créé avant l'arrivée de cette fonction peut demander l'intervention du support Azure.

Or l'[ADR-0019](0019-strategie-environnements-prod-staging.md) prévoit déjà, au lancement de la vraie production, un serveur PostgreSQL dédié et de préférence un environnement Container Apps séparé.

## Decision

**L'accès privé est mis en place pour la production seulement, en créant ses nouvelles ressources** (#215, été 2027), et non en modifiant celles d'aujourd'hui.

- Un réseau virtuel avec deux sous-réseaux : un pour l'environnement Container Apps (`/27` au moins, délégué à `Microsoft.App/environments`), un pour le point de terminaison privé.
- Un environnement Container Apps de production créé dans ce réseau, avec une entrée publique : l'API reste joignable comme aujourd'hui.
- Un serveur PostgreSQL de production avec un point de terminaison privé, la zone DNS privée `privatelink.postgres.database.azure.com`, et **aucune règle de pare-feu publique**.
- La tâche de migration (ADR-0025) tourne dans ce même environnement : elle atteint la base sans ouverture supplémentaire.

La bêta garde le réseau actuel. Aucune règle de pare-feu permanente pour un poste personnel, sur aucun des deux serveurs : l'accès d'un poste s'ouvre pour une intervention et se referme après.

### Surcoût

Tarifs publics d'Azure, en euros hors taxes, relevés le 2026-12-28 par l'[API des prix](https://learn.microsoft.com/en-us/rest/api/cost-management/retail-prices/azure-retail-prices), pour un mois de 730 heures :

| Élément                                                         | Prix horaire | Par mois         |
| --------------------------------------------------------------- | ------------ | ---------------- |
| Répartiteur de charge Standard, imposé par le réseau virtuel    | 0,0228 €     | 16,6 €           |
| Deux adresses IP publiques Standard (entrée et sortie)          | 0,0046 € × 2 | 6,7 €            |
| Point de terminaison privé                                      | 0,0091 €     | 6,6 €            |
| Zone DNS privée                                                 |              | 0,5 €            |
| **Total fixe**, sans compter le trafic (0,0091 € par Go traité) |              | **environ 30 €** |

Ce coût est fixe : il court même quand l'app est endormie (`minReplicas = 0`). Il dépasse à lui seul la facture de la bêta (ADR-0019). Le serveur PostgreSQL dédié n'est pas compté ici, il relève de l'ADR-0019.

## Alternatives Considered

### Alternative 1: Accès privé pour tout, dès maintenant

- **Pros**: la bêta est protégée aussi
- **Cons**: recréer l'environnement, ses apps, leurs certificats et leurs domaines, avec une coupure pour les testeurs ; environ 30 € par mois sans public
- **Why not**: le même travail serait à refaire au lancement

### Alternative 2: Garder l'accès actuel en production

- **Pros**: rien à payer, rien à faire
- **Cons**: la base de vraies personnes, mineurs compris, ne tient qu'à un mot de passe
- **Why not**: acceptable pour une bêta, pas pour une base ouverte au public

### Alternative 3: Une adresse de sortie fixe, autorisée dans le pare-feu

- **Pros**: une seule adresse autorisée, pas de zone DNS
- **Cons**: demande aussi un réseau virtuel, plus une passerelle NAT (0,041 € par heure, environ 30 € par mois) à la place du point de terminaison privé (6,6 €)
- **Why not**: plus cher, et la base garde une adresse publique

### Alternative 4: Connexion par identité Entra ID, sans mot de passe

- **Pros**: gratuit, aucun mot de passe à voler, possible sans réseau virtuel
- **Cons**: jeton court à renouveler dans le client de base ; la base reste joignable de tout Azure
- **Why not**: ne remplace pas l'isolation réseau. C'est la mesure à reprendre si le surcoût est refusé

## Consequences

### Positive

- La base de production n'a plus d'adresse joignable depuis l'extérieur du réseau
- Aucune coupure : tout est créé à neuf avant l'ouverture

### Negative

- Environ 30 € fixes par mois de plus en production
- Lire la base depuis un poste ne se fait plus en ouvrant une règle de pare-feu : il faut passer par une tâche dans l'environnement

### Risks

- **Mauvaise résolution DNS**, la base devient injoignable. Mitigation : essayer la connexion depuis l'environnement avant de fermer l'accès public
- **Prix qui bougent d'ici 2027**. Mitigation : refaire le relevé avant de créer les ressources
- **Refus du surcoût**. Mitigation : alternative 4, et noter la décision ici
