# Tests — FFD Connect

Vue d’ensemble des stratégies de tests (backend et client) et de leur exécution.

## Backend (NestJS)

### Types de tests

| Type                 | Emplacement                                                                             | Base de données                    | Rôle                                                                              |
| -------------------- | --------------------------------------------------------------------------------------- | ---------------------------------- | --------------------------------------------------------------------------------- |
| **Unitaires**        | `src/**/*.spec.ts`                                                                      | Mockée (Prisma mock)               | Logique métier, services, controllers, guards, utils.                             |
| **Intégration HTTP** | `test/*.e2e-spec.ts`                                                                    | Mockée (Prisma ou services mockés) | Contrats HTTP, validation des DTO (ValidationPipe), routes. Sans base ni Redis.   |
| **Intégration DB**   | `test/*.integration-spec.ts`, `test/*-db.e2e-spec.ts`, `test/*-integration.e2e-spec.ts` | Réelle (PostgreSQL + Redis)        | Requêtes Prisma, migrations, parcours HTTP avec vraie base (ex. login, check-in). |

Les fichiers `test/*.e2e-spec.ts` montent l’application Nest complète et utilisent **supertest** pour appeler les routes, mais remplacent Prisma (ou certains services) par des mocks. Ils ne touchent pas à la base : ce sont des **tests d’intégration HTTP**, pas des e2e “full stack”. Une spec e2e qui a besoin de la vraie base porte le suffixe `-db.e2e-spec.ts` et tourne dans la suite d’intégration ; la suite e2e mockée remplace `DATABASE_URL` par une adresse injoignable : toute requête y échoue. Une spec mal nommée dont les assertions dépendent d’une requête échoue ; une erreur rattrapée par l’application (tâche de fond, écriture « au mieux ») ne laisse qu’un message `Can't reach database server` dans les journaux. Les passes de démarrage qui interrogent la base sont coupées dans `applyE2EOverrides` (`test/test-app.factory.ts`), donc un passage propre n’en journalise aucun.

### Commandes

- `pnpm test` — unitaires (Jest, config `jest.config.js`)
- `pnpm test:cov` — unitaires + couverture (seuils dans `packages/jest-config/backend.js`)
- `pnpm test:e2e` — specs HTTP mockées (config `test/jest-e2e.json`) : aucune base, aucun Redis, aucun `.env.test`
- `pnpm test:integration` — specs avec vraie base (config `test/jest-integration.json`)

### Lancer les tests avec base en local

1. `cp apps/backend/.env.test.example apps/backend/.env.test` (valeurs factices, identiques au job CI, aucun secret).
2. Démarrer une Postgres 15 et un Redis **jetables** sur les ports 5440 et 6390 (commandes `docker run` dans [apps/backend/test/README.md](../../apps/backend/test/README.md)). Jamais la base de dev : les suites effacent leurs tables.
3. `pnpm --filter backend test:integration` (ou `-- <fichier>` pour une seule spec).

Sans `DATABASE_URL` (ni variable exportée, ni `.env.test`), le `globalSetup` s’arrête aussitôt avec un message qui indique quoi faire.

En CI (job `backend-test`), les migrations sont appliquées sur une Postgres de test, puis les unitaires, la suite d’intégration et la suite e2e mockée sont exécutés.

---

## Client (React Native / Expo)

### Types de tests

| Type                       | Emplacement                        | Rôle                                                                                               |
| -------------------------- | ---------------------------------- | -------------------------------------------------------------------------------------------------- |
| **Unitaires / composants** | `src/**/__tests__/*.test.{ts,tsx}` | Hooks, services, écrans, contextes, composants (Jest + Testing Library).                           |
| **E2E (Maestro)**          | `.maestro/*.yaml`                  | Parcours sur simulateur/appareil (login, compétitions, scan, etc.). Non exécutés en CI par défaut. |

### Commandes

- `pnpm test` — unitaires
- `pnpm test:cov` — unitaires + couverture (seuils dans `apps/client/jest.config.js`)
- `pnpm test:e2e` — Maestro (depuis `apps/client`) : nécessite un build installé sur simulateur ou appareil.

Voir [apps/client/README.md](../../apps/client/README.md) pour lancer les e2e Maestro (prérequis, app ID, etc.).

---

## Couverture

- **Backend** : seuils globaux (statements/lines/functions 90 %, branches 70 %). Script racine : `pnpm check:coverage` (compare backend + client aux seuils).
- **Client** : seuils globaux 80 % (tous métriques). Exclusions dans `apps/client/jest.config.js` (wrappers natifs, config, mocks).

Les rapports sont envoyés à Codecov en CI pour les deux apps.
