# @ffd-connect/shared

Types et utilitaires partagés entre le backend et le client FFD Connect.

## Exports actuels

- **ID** : Type alias pour les identifiants uniques (UUID)
- **DANCE_CAPABILITIES**, **DanceCapability**, **isDanceCapability** : capacités d'un domaine de danse (ADR-0026).
- **DISCIPLINES**, **Discipline**, **DISCIPLINE_LABELS**, **normalizeDiscipline**, **formatDiscipline** : valeurs stockées, saisies reconnues et libellés des disciplines de la danse sportive (#1024).
- **findDance**, **mpmFromRawBpm**, **mpmFromTypedTempo**, **DanceTempo** : reconnaissance d'une danse et conversion BPM → MPM, à partir des danses du référentiel (#1028).

## Usage

Types **et** valeurs s'importent depuis le backend, le client et le back-office :

```ts
import { DANCE_CAPABILITIES, type DanceCapability } from '@ffd-connect/shared';
```

## Résolution à l'exécution (#1035)

`.npmrc` fixe `symlink=false` : pnpm ne met alors **aucun** paquet du workspace dans `node_modules`, même déclaré `injected`. Rétablir `symlink` reconstruit tout l'arbre `node_modules` dont dépend le build mobile ; on ne le fait pas. Chaque contexte résout donc le paquet ainsi :

| Contexte                                                               | Ce qui est chargé              | Comment                                                                                                                           |
| ---------------------------------------------------------------------- | ------------------------------ | --------------------------------------------------------------------------------------------------------------------------------- |
| Backend depuis le dépôt (`nest start`, `tsc`, Jest, scripts `tsx`, CI) | `packages/shared/dist`         | lien `node_modules/@ffd-connect/shared` → `packages/shared`, créé par le `postinstall` racine (`scripts/link-shared-package.mjs`) |
| Image backend                                                          | copie de `dist` dans le bundle | `pnpm deploy` injecte le paquet ; le Dockerfile compile `dist` juste avant                                                        |
| Client (Metro : dev, `expo export`, EAS) et Jest client                | `packages/shared/dist`         | alias `paths` du `tsconfig.json` client (lu par Metro), ou le lien ci-dessus                                                      |
| Back-office (Vite, Vitest)                                             | `packages/shared/src`          | alias `resolve.alias` de `vite.config.ts` + `paths` du `tsconfig.json` : Vite ne pré-compile pas un paquet lié en CommonJS        |

Points à retenir :

- `dist` est compilé par le script `prepare` du paquet à chaque `pnpm install` (EAS compris). Après une modification de `src`, le backend et le client voient l'ancienne version tant que `dist` n'est pas recompilé : lancer `pnpm shared:dev` (compilation en continu) ou `pnpm --filter @ffd-connect/shared build`.
- Le `postinstall` ne crée le lien que si `scripts/` est présent : l'archive EAS (`.easignore`) et les Dockerfiles web ne l'embarquent pas, et n'en ont pas besoin (Metro et Vite passent par leur alias).
- Le backend ne doit **pas** avoir d'alias `paths` vers ce paquet : `nest build` réécrirait l'import en chemin relatif, faux dans `dist/` comme dans l'image (`apps/packages/...`). L'import compilé doit rester `require("@ffd-connect/shared")`.
- Un import de valeur est couvert par un test dans chaque app (`dance-capabilities.spec.ts` côté backend, `sharedPackage.test.ts` côté client et back-office).

## Extension

Ce package peut être enrichi avec d'autres types ou constantes partagés (DTOs, enums, constantes métier) pour réduire la duplication entre backend et client.
