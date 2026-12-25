# Tests e2e et d’intégration backend

Deux suites Jest vivent dans ce dossier, séparées par le nom des fichiers :

| Suite                      | Config                       | Fichiers                                                                 | Base / Redis              | Commande                |
| -------------------------- | ---------------------------- | ------------------------------------------------------------------------ | ------------------------- | ----------------------- |
| **E2E mockés (HTTP)**      | `test/jest-e2e.json`         | `*.e2e-spec.ts` (sauf les deux suffixes ci-dessous)                      | Aucune : Prisma est mocké | `pnpm test:e2e`         |
| **Intégration (vraie DB)** | `test/jest-integration.json` | `*.integration-spec.ts`, `*-db.e2e-spec.ts`, `*-integration.e2e-spec.ts` | PostgreSQL + Redis réels  | `pnpm test:integration` |

**Règle de nommage** : une spec e2e qui lit ou écrit la vraie base porte le suffixe `-db.e2e-spec.ts`. La suite e2e mockée remplace `DATABASE_URL` par une adresse injoignable (`test/setup/e2e-env.ts`) : toute requête y échoue, en local comme en CI. Une spec mal nommée dont les assertions dépendent d'une requête échoue ; une requête dont l'application rattrape l'erreur (tâche de fond, écriture « au mieux ») journalise seulement `Can't reach database server`. Les passes de démarrage qui interrogent la base sont coupées dans `applyE2EOverrides` (`test/test-app.factory.ts`) : un passage propre n'en journalise aucun, et une nouvelle occurrence signale une spec qui touche la base.

## E2E mockés : rien à préparer

Aucune base, aucun Redis, aucun `.env.test`. `test/setup/e2e-env.ts` fournit des valeurs factices aux variables que l’application valide au démarrage.

```bash
# Depuis la racine du monorepo
pnpm --filter backend test:e2e                    # toute la suite
pnpm --filter backend test:e2e -- auth.e2e-spec   # un fichier
```

## Intégration : base et Redis jetables

Le `globalSetup` (`test/setup/global-setup.ts`) lit `apps/backend/.env.test` si `DATABASE_URL` n’est pas déjà défini (la CI l’injecte directement), puis prépare la base. Sans `DATABASE_URL`, il s’arrête tout de suite avec un message qui renvoie ici.

Recette locale, sur une base et un Redis **jetables** uniquement (jamais la base de dev : les suites effacent leurs tables) :

```bash
cd apps/backend
cp .env.test.example .env.test   # valeurs factices, identiques au job CI
docker run -d --rm --name ffd-test-pg -e POSTGRES_USER=test -e POSTGRES_PASSWORD=test -e POSTGRES_DB=test -p 5440:5432 postgres:15
docker run -d --rm --name ffd-test-redis -p 6390:6379 redis:7
pnpm test:integration                                  # toute la suite
pnpm test:integration -- competitions-db.e2e-spec      # un fichier
docker stop ffd-test-pg ffd-test-redis
```

La suite tourne dans un seul processus à la fois (base partagée), relancé dès qu'il
dépasse 1,5 Go (`workerIdleMemoryLimit`) : sans cela, elle atteint la limite mémoire de
Node en CI. Ne pas remettre `--runInBand`, qui désactive ce relancement.

Les ports 5440 et 6390 évitent la Postgres et le Redis de `docker compose --profile infra`. Sans Redis, une suite peut échouer au teardown alors que tous ses tests passent.

## Base de test : migrations réelles (#272)

Le `globalSetup` de la suite d’intégration construit la base avec **`prisma migrate deploy`**, comme le job de migration du déploiement, puis vérifie avec `prisma migrate diff --exit-code` que le schéma Prisma n’a aucun changement sans migration. Toute migration (schéma et données écrites à la main) est donc rejouée à chaque PR ; une migration cassée ou oubliée fait échouer la CI.

- Idempotent : sur une base à jour, `migrate deploy` ne fait rien (verrou consultatif Postgres en cas d’exécutions concurrentes).
- Une base créée par l’ancien `prisma db push` n’a pas d’historique de migrations : `migrate deploy` la refuse (P3005). Utiliser une base neuve.
- Préparer la base seule, sans lancer de test : `pnpm --filter backend test:db:prepare` (avec `DATABASE_URL` exporté).
