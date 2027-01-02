# Module Clubs

## 1) Role metier

Le domaine clubs porte l'espace club: parametres d'inscription, membres, partenariats (couples), et equipes solo.

## 2) Fonctionnalites

- Lecture/mise a jour du mode d'inscription du club.
- Recuperation du statut HelloAsso.
- Gestion des partenariats (creation, validation, cloture).
- Recuperation des membres eligibles aux partenariats.
- Gestion des solo teams (CRUD fonctionnel partiel: create/list/detail/add/remove members).

## 3) Endpoints backend

Base controller: `apps/backend/src/clubs/clubs.controller.ts`

Routes:

- `GET /clubs/me/registration-mode` : seule source du mode d'inscription
  (paramètres du club, bouton « S'inscrire » ; `null` sans club, #665)
- `PATCH /clubs/me/registration-mode`
- `GET /clubs/me/helloasso` : statut HelloAsso ; son champ `registrationMode`
  est **déprécié** (#665), conservé pour les applications déjà installées.
  À retirer quand la version minimale de l'app lit
  `GET /clubs/me/registration-mode`.
- `PUT /clubs/me/helloasso` : relie la cle HelloAsso du club (#1582). La cle est
  essayee avant d'etre enregistree, l'association est lue chez HelloAsso et
  l'adresse de notification y est inscrite. `organizationSlug` est facultatif :
  il ne sert que si HelloAsso ne dit pas a qui est la cle
  (`code: HELLOASSO_ORGANIZATION_REQUIRED`).
- `GET /clubs/me/partnerships`
- `POST /clubs/me/partnerships`
- `PATCH /clubs/me/partnerships/:id/end`
- `PATCH /clubs/me/partnerships/:id/validate`
- `GET /clubs/me/partnerships/clubs`
- `GET /clubs/me/partnerships/members`
- `GET /clubs/me/solo-teams`
- `POST /clubs/me/solo-teams`
- `GET /clubs/me/solo-teams/:id`
- `POST /clubs/me/solo-teams/:id/members`
- `DELETE /clubs/me/solo-teams/:id/members/:userId`

Adhésions de saison (#647) : `apps/backend/src/club-memberships/`. `:season` est
l'année de début de la saison fédérale (2027 = du 01/09/2027 au 31/08/2028).

- `GET /club-memberships/campaigns/:season` et `PUT` (compte club) : ouverture
  de la campagne et formules ; saison en cours ou suivante seulement
- `GET /club-memberships/campaigns/:season/members` (compte club) : suivi
  « réglés, en attente, non renouvelés »
- `PUT /club-memberships/campaigns/:season/members/:userId` et `DELETE`
  (compte club) : enregistrer un règlement, corriger ou retirer une adhésion
- `GET /club-memberships/me` et `PUT /club-memberships/me/:season` (licencié) :
  voir la campagne de son club et choisir une formule

Annonces du club (#646) : `apps/backend/src/announcements/`.

- `GET /club-announcements` (compte club) : annonces envoyées, nombre de membres
  joignables et envois restants
- `POST /club-announcements` (compte club) : envoyer un message à tous les
  membres

## 4) Integration client

Points client principaux:

- `apps/client/src/features/club/services/ClubService.ts`
- `apps/client/src/features/club/screens/*`
- `apps/client/src/navigation/AppNavigator.tsx` (cluster ecrans club)

Ecrans relies:

- `ClubDashboard`
- `ClubCompetitions`
- `ClubCompetitionEditor`
- `ClubMembers`
- `ClubMemberEditor`
- `ClubMemberships`
- `ClubRegistrations`
- `ClubCouples`
- `ClubSoloTeams`
- `ClubSoloTeamDetail`

## 5) Regles metier

- Comité fédéral (#649) : `Club.committeeId` désigne un comité départemental ou régional (`Committee`, régional si `parentId` est nul) ; géré par `AdminCommitteesService`, voir `docs/exploitation/backoffice-admin.md`.

- Le mode d'inscription club impacte directement les workflows competitions.
- Le partenariat peut impliquer un club secondaire et une validation explicite.
- Les filtres d'eligibilite membres (categorie, age, niveau) sont appliques cote client en pre-validation UX.
- Certaines operations club necessitent role `CLUB` (ou droits equvalents backend).
- Adhésions (#647) :
  - périmètre : l'adhésion annuelle au club de compétition seulement. Les cours,
    le planning et la facturation d'une école de danse n'en font pas partie ;
  - le libellé et le montant sont figés quand la formule est choisie : modifier
    ou retirer une formule ne change pas ce qui est dû ;
  - le membre peut changer d'avis tant que le club n'a pas enregistré le
    règlement ; une adhésion réglée ne se modifie plus que par le club ;
  - le suivi ne sert que le nom et l'adhésion des membres **actuels** du club :
    ni e-mail, ni âge, ni licence (des membres sont mineurs) ;
  - l'adhésion figure dans l'export des données du membre et disparaît avec son
    compte ;
  - écrans : `ClubMemberships` pour le club (depuis le tableau de bord), section
    « Adhésion au club » de l'onglet Carrière pour le membre ;
  - pas encore de paiement en ligne ni de relance.
- Annonces (#646) :
  - destinataires : tous les licenciés **actuels** du club qui ont un compte
    actif. Le club ne choisit pas de destinataire et n'apprend que leur nombre,
    jamais leurs noms (des membres sont mineurs) ;
  - 3 annonces au plus par 24 heures et par club ; un envoi rejoué avec le même
    `id` est refusé (409), il n'y a donc pas de doublon ;
  - le membre peut couper ces notifications dans ses réglages ; il ne peut pas
    répondre ;
  - l'envoi est partagé avec les annonces du back-office
    (`AnnouncementDeliveryService`), dont l'historique exclut celles des clubs ;
  - écran : `ClubAnnouncements`, depuis le tableau de bord du club.

## 6) Flux principal (couple club)

1. Le club charge les membres eligibles.
2. Creation d'un partenariat via `POST /clubs/me/partnerships`.
3. Si besoin, validation secondaire `PATCH .../validate`.
4. Le partenariat devient exploitable pour les inscriptions competitions.

## 7) Risques et points d'attention

- Couplage fort avec `competitions` et `career`.
- Les incoherences de statut partenariat creent des blocages d'inscription.
- Le filtrage client ne remplace pas les controles d'autorisation backend.
