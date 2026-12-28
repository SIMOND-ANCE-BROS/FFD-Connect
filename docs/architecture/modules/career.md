# Module Career

## 1) Role metier

Le module career construit la vue "carriere danseur": partenariats, historique d'inscriptions et resultats.

## 2) Fonctionnalites

- Consultation de sa propre carriere.
- Consultation de la carriere d'un autre utilisateur.
- Recherche de membres pour consultation de carriere.
- Parcours vers le championnat de France (`selection`), sur sa propre carriere seulement.

## 3) Endpoints backend

Base controller: `apps/backend/src/career/career.controller.ts`

Routes:

- `GET /career/me`
- `GET /career/search-members?q=...`
- `GET /career/user/:userId`

## 4) Integration client

Points client principaux:

- `apps/client/src/services/BackendService.ts`
- `apps/client/src/features/career/hooks/useCareerLogic.ts`
- `apps/client/src/features/career/hooks/useCareerUserLogic.ts`
- ecrans `CareerScreen`, `ViewCareerScreen`

## 5) Regles metier

- La carriere est un agregat transverse:
  - partenariats (origine clubs)
  - inscriptions (origine competitions)
  - resultats (origine competitions)
- La recherche membre impose un seuil minimal de saisie (>= 2 caracteres cote client).
- La visibilite de certaines donnees depend des droits backend.
- Parcours vers le championnat de France (#6), `selection-path.util.ts` : couples, Latines et Standards, reglement sportif 2025, articles 15 et 16.
  - Championnat regional de la saison : obligatoire, et suffisant en Juvenile et Junior I.
  - Ailleurs, classement Top Danse : les deux meilleurs resultats (un seul en Junior II) des trois dernieres Coupes de France. Pas de Latines en Senior V.
  - Une participation vient d'un resultat ou d'un check-in. Le calendrier federal ne donne pas le type exact : Coupe de France et championnat regional se reconnaissent alors a leur titre.
  - L'app n'annonce jamais une selection : le nombre de couples est fixe chaque annee par la federation. Les points Top Danse ne sont pas connus.
  - Jamais renvoye par `GET /career/user/:userId`.

## 6) Flux principal

1. Chargement `GET /career/me` pour le profil courant.
2. Recherche membre via `GET /career/search-members`.
3. Ouverture detail tiers via `GET /career/user/:userId`.

## 7) Risques et points d'attention

- Le module depend de la qualite des donnees des autres domaines.
- Forte sensibilite aux regressions de jointure/aggregation cote backend.
- Les performances doivent rester stables pour les profils riches en historique.
