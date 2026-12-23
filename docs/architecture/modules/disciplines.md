# Module Disciplines

## 1) Role metier

Referentiel des domaines de danse (les « familles de danses » de la federation) et de leurs disciplines, avec les capacites que chaque domaine utilise (ADR-0026, epic #1019). Etape 1 (#1022) : le referentiel existe et est servi en lecture. Etape 2 (#1023) : les disciplines des danseurs (`UserDiscipline`) sont ecrites en double, mais rien ne les lit encore ; les profils, epreuves et ecrans lisent toujours les anciennes colonnes (#1024, #1026).

## 2) Donnees

Schema : `apps/backend/prisma/schema/discipline.prisma`.

- `DanceDomain` : `code` unique et stable (ex. `LATINES_STANDARDS`), `label` francais, `position` (ordre d'affichage), `capabilities String[]`.
- `Discipline` : `code` unique et stable (`LATIN`, `STANDARD`, `TEN_DANCE`), `label`, `domainId`, `position`, `active`, `aliases String[]` (cles de saisie normalisees : minuscules, sans accents, lettres et chiffres seulement).

Les lignes de reference de « Latines & standards » sont inserees par la migration `20261124120000_dance_discipline_catalog` (insertions idempotentes), pas par un seed : toutes les bases les recoivent en appliquant les migrations.

- `UserDiscipline` (#1023) : `userId` (suppression en cascade avec le compte), `disciplineId`, `passportLevel` (`PassportLevel?`), `competitionLevel` (texte), `primary`. Unique sur (`userId`, `disciplineId`), index sur `disciplineId`.

### Double ecriture (etape 2, #1023)

Les anciennes colonnes restent la source de verite et la seule lue : `User.category`, `passportLevelLatin` / `passportLevelStandard`, `competitionLevelLatin` / `competitionLevelStandard`, et l'ancien niveau unique `competitionLevel` (encore lu en repli, #239). Tout code qui en ecrit une appelle `syncUserDisciplines(tx, userId)` (`src/disciplines/user-disciplines.sync.ts`) dans la meme transaction, apres l'ecriture : les lignes du domaine « Latines & standards » sont recalculees depuis les colonnes stockees, celles des autres domaines ne sont pas touchees. Ecrivains actuels : inscription (`AuthService.register`), creation et modification au back-office (`AdminUserAccountsService.create`, `AdminUsersService.update`), script de reprise du niveau unique (`scripts/backfill-user-competition-level.utils.ts`, une transaction par compte). Un nouvel ecrivain de ces colonnes doit faire de meme.

Deux scripts ecrivent `User.category` sans double ecriture, ce qui est accepte pour cette etape : `scripts/sync-licensees-from-compete.ts` (import de donnees de developpement) et `repairBetaLicenseCategories` (`scripts/seed-beta-testers.utils.ts`, reparation ponctuelle des comptes beta). Leurs ecarts sont rattrapes par le recalcul complet prevu avant la bascule de la lecture (#1024), et la requete de controle de `docs/exploitation/disciplines-danseurs.md` les fait apparaitre.

Sens inverse : rien n'ecrit encore `UserDiscipline` directement, donc le sens `UserDiscipline` vers les anciennes colonnes n'existe pas. Il arrive avec #1024, quand les ecrans ecriront les disciplines ; tant que les anciennes colonnes existent (jusqu'a #1029), toute ecriture de `UserDiscipline` devra les mettre a jour dans la meme transaction.

Regles (`deriveUserDisciplines`) :

| Ancienne valeur                                                                                           | Lignes `UserDiscipline`                                                                                                                        |
| --------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| `category` « Latin » (et variantes, ex. « latines »)                                                      | `LATIN`, principale                                                                                                                            |
| `category` « Standard » (et variantes)                                                                    | `STANDARD`, principale                                                                                                                         |
| `category` « Ten Dance » (« 10 danses »…)                                                                 | `LATIN` + `STANDARD` + `TEN_DANCE` (principale, sans niveau)                                                                                   |
| Niveau Passeport ou compétition Latine / Standard                                                         | Recopie sur `LATIN` / `STANDARD`, ligne ajoutee (non principale) si besoin                                                                     |
| `category` inconnue ou vide, niveau vide                                                                  | Rien                                                                                                                                           |
| Aucun niveau de competition valide par discipline, mais un ancien niveau unique `competitionLevel` valide | Recopie comme `planCompetitionLevelBackfill` : Latin → `LATIN`, Standard → `STANDARD`, sinon les deux (c'est le repli de lecture actuel, #239) |

La normalisation de `category` est celle de `normalizeDiscipline` (`packages/shared/src/discipline-names.ts`), seule copie des valeurs, saisies reconnues et libelles pour le backend, l'app et le back-office (#1024). Elle accepte depuis #1024 quelques graphies de plus que le SQL des reprises (ponctuation ignoree : « Ten-Dance », « TEN_DANCE », « latins »).

La migration `20261125130000_user_discipline` a repris l'existant avec les memes regles, en SQL idempotent (une ligne deja presente n'est pas modifiee). `test/user-discipline-backfill.integration-spec.ts` rejoue ce SQL et le compare a `deriveUserDisciplines`. Controle a lancer sur staging apres le deploiement (comptes avant/apres, ecarts) : `docs/exploitation/disciplines-danseurs.md`.

Limite connue : apres un retour arriere sur une revision anterieure a #1023, cette revision ecrit les anciennes colonnes sans `UserDiscipline`. Avant de basculer la lecture (#1024), recalculer les lignes de tous les comptes.

### Discipline des epreuves (etape 3, #1024)

`Event.disciplineId` (facultatif, suppression de la discipline refusee tant qu'une epreuve l'utilise) est deduit de `Event.category`, qui reste la source de verite jusqu'a #1029. Tout code qui cree une epreuve ou change sa `category` passe par `eventDisciplineIds` ou `withDisciplineIds` (`src/disciplines/event-disciplines.ts`) : editeur de programme du club, epreuves par defaut et epreuves deduites des documents FFD, import de donnees de developpement (`scripts/sync-licensees-from-compete.ts`).

`disciplineId` est vide pour une `category` qui ne nomme pas de discipline (« Solo Team »), pour les donnees d'exemple des scripts `seed*`, et pour une epreuve ecrite par une revision anterieure du serveur. Une lecture doit donc prevoir le repli sur `category`.

La migration `20261223150000_event_discipline` a rempli l'existant avec la meme correspondance ; `test/event-discipline-backfill.integration-spec.ts` compare le SQL et le code. Relancer son `UPDATE` rattrape les epreuves sans discipline : il ne modifie pas celles qui en ont une.

## 3) Capacites

Liste fermee : `DANCE_CAPABILITIES` dans `packages/shared/src/discipline.ts` (`COUPLE`, `TEAM`, `PASSPORT`, `COMPETITION_LEVELS`, `TEMPO_PLAYER`, `COMPETITION_SKATING`). Le backend importe la liste et `isDanceCapability` directement depuis `@ffd-connect/shared` (#1035, voir `packages/shared/README.md`). Une valeur inconnue stockee en base est ignoree dans la reponse.

## 4) Endpoint

Base controller : `apps/backend/src/disciplines/disciplines.controller.ts`.

- `GET /api/v1/disciplines` — public, sans authentification (limite globale par IP). Reponse `{ domains: [{ code, label, capabilities, disciplines: [{ code, label, aliases }] }] }`, domaines et disciplines actives dans l'ordre d'affichage. Ni id ni donnee personnelle. `Cache-Control: public, max-age=3600`. Bornes : 50 domaines, 100 disciplines par domaine.

## 5) Usage client

Aucun pour l'instant. Le client et le back-office liront ce referentiel a la place de leurs listes en dur (#1024) et masqueront les modules selon les capacites (#1026).
