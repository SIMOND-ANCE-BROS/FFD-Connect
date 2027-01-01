# Niveaux de compétition – par discipline (Règlement Sportif FFDanse)

Ce document décrit comment l'application gère le **niveau de compétition** (Débutant, Intermédiaire, Avancé, International) et ce qui reste à compléter pour l'accession aux niveaux supérieurs.

---

## 1. Principe : un niveau par discipline

- Le niveau de compétition est **propre à chaque discipline** : un danseur peut être Débutant en Standards et International en Latines.
- Il est stocké sur l'utilisateur dans `competitionLevelLatin` et `competitionLevelStandard`.
- L'ancien champ unique `competitionLevel` est **déprécié** (#239) : il n'est plus lu qu'en repli, pour un profil qui n'a **aucun** niveau par discipline ; l'API le sert encore aux anciennes versions de l'app, dérivé des niveaux par discipline (le plus élevé). Retrait en deux phases : `docs/exploitation/retrait-niveau-competition-unique.md`. La migration `20261009150000_user_competition_level_per_discipline` l'a recopié au mieux : discipline déclarée Latin → niveau Latines seulement, Standard → niveau Standards seulement, sinon (10 danses ou inconnue) les deux.
- Un back-office qui n'envoie que l'ancien champ voit sa valeur recopiée dans les deux disciplines.
- Toute règle qui dépend du niveau le lit via `getCompetitionLevelForCategory(user, disciplineDeLÉpreuve)` (`apps/backend/src/common/competition-level`).

### 1.1 10 danses

- Les épreuves 10 danses sont **uniquement des majeures**, ouvertes aux danseurs qui pratiquent **les deux disciplines** (Latines **et** Standards), **sans condition de niveau** (décision produit, révisable).
- « Pratique une discipline » = un niveau renseigné dans cette discipline **ou** la discipline déclarée (`category`, « Ten Dance » valant les deux). Profil sans aucune information de discipline : non bloquant.
- La déduction des épreuves depuis les documents FFD classe toute épreuve 10 danses en majeure, sans niveau.

### 1.2 Indépendance vis-à-vis du Passeport Danse

- Le niveau de compétition **n'est pas déduit** des couleurs du Passeport Danse (`passportLevelLatin` / `passportLevelStandard`, concept distinct).
- Le calcul du niveau conseillé à la création d'un couple ne filtre plus les niveaux selon le passeport (il le faisait auparavant).
- L'ordre des couleurs (`PASSPORT_LEVEL_ORDER`, `hasAtLeastPassport`) reste utilisé pour les niveaux **solo** Novice / Confirmé / Expérimenté (`solo-rules`), autre concept.

### 1.3 Plafond de niveau selon la classe d'âge (3.1–3.5)

En cas de changement de classe d'âge, le niveau maximum autorisé est plafonné :

| Classe d'âge du couple | Niveau maximum |
| ---------------------- | -------------- |
| Juvénile I             | Intermédiaire  |
| Juvénile II            | Intermédiaire  |
| Junior I               | Intermédiaire  |
| Junior II              | Avancé         |
| Youth                  | Avancé         |
| Adulte, Senior I–V     | International  |

- **Implémenté** : `getMaxLevelForCoupleAgeGroup()` et `getAllowedLevelsForCouple(classeDÂge)`.

### 1.4 Où le niveau par discipline est utilisé

- Éligibilité aux épreuves (liste des compétitions, écran de détail, inscription) : une seule règle, `evaluateEventEligibility`, pour que le badge « Inéligible » de la liste corresponde au détail.
- Inscription : sans niveau fourni, le niveau du profil dans la discipline de l'épreuve est utilisé.
- Notifications « Nouvelle compétition ».
- Niveau conseillé à la création d'un couple : un niveau par discipline (le plus bas des deux partenaires, borné par la classe d'âge).
- Niveau d'une Solo Team : le plus haut niveau de chaque membre, toutes disciplines confondues.

---

## 2. Accession aux niveaux supérieurs (à compléter)

Le règlement prévoit des conditions d'accession (2.1 Intermédiaire, 2.2 Avancé, 2.3 International : Critériums, épreuves classificatrices, points). Elles ne changent **jamais un niveau automatiquement** : le niveau de chaque discipline est saisi (back-office), et l'app montre seulement la progression (#6). Les conditions liées au Passeport Danse ne sont pas appliquées (décision produit, cf. 1.2).

### 2.1 Conditions pour les couples (règlement technique 2025)

Source : article 3 du « Règlement Technique Danses Latines et Standards applicable à compter du 1er septembre 2025 » de la FFDanse (pages 4 et 5), dans chaque spécialité. Les changements prennent effet au 1er septembre.

| Passage                  | Conditions                                                                                                                     | Passeport Danse des deux partenaires |
| ------------------------ | ------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------ |
| Débutant → Intermédiaire | au moins une épreuve dans la saison                                                                                            | vert                                 |
| Intermédiaire → Avancé   | 10 épreuves classificatrices, dont 1 critérium national dans le niveau (sauf si aucun critérium n'est organisé dans la saison) | violet                               |
| Avancé → International   | adultes et seniors : 1 critérium national dans le niveau et 750 points depuis l'accession au niveau avancé                     | rouge                                |

Précisions du même article :

- Un couple classé dans les trois premiers du championnat de France passe directement au niveau maximum de sa classe d'âge ; même règle pour les trois premiers du classement Top Danse au 31 août (Junior II, Youth, Adulte, Seniors).
- Après un changement de partenaire au niveau intermédiaire, il suffit qu'un seul des deux remplisse les conditions du passage en avancé.
- Un changement de niveau en Junior I ou II vaut aussi dans l'autre classe d'âge.
- La fédération peut adopter chaque saison des règles temporaires : **un calcul de l'app reste indicatif**.
- Un passeport validé doit parvenir à la fédération avant le 15 août pour compter au 1er septembre (article 8).

Ces règles remplacent celles du règlement sportif 2023 (passeport orange, 2 critériums, points sur deux saisons). Le schéma des couples de l'annexe 3 du règlement sportif 2025 (page 23) est vide dans notre copie (`docs/references/ffd-reglement-2025/input.md`) : aucune contradiction n'y est visible, mais il n'a pas pu être comparé.

### 2.2 Barème de points (annexe 3 du règlement technique 2025)

Seuls les couples **adultes et seniors de niveau avancé** marquent des points, dans les **épreuves classificatrices** des compétitions nationales inscrites au calendrier fédéral.

Points = base de la place × coefficient du nombre de couples, arrondi comme dans le tableau officiel.

| Couples dans l'épreuve | 1 à 3 | 4 à 7 | 8 à 14 | 15 à 28 | 29 à 56 | 57 à 112 | 113 et plus |
| ---------------------- | ----- | ----- | ------ | ------- | ------- | -------- | ----------- |
| Coefficient            | 0,7   | 0,8   | 1      | 1,2     | 1,3     | 1,4      | 1,5         |

| Place | Base | Place | Base | Place | Base | Place       | Base |
| ----- | ---- | ----- | ---- | ----- | ---- | ----------- | ---- |
| 1     | 100  | 8     | 65   | 15    | 23   | 22          | 16   |
| 2     | 95   | 9     | 60   | 16    | 22   | 23          | 15   |
| 3     | 90   | 10    | 55   | 17    | 21   | 24          | 14   |
| 4     | 85   | 11    | 45   | 18    | 20   | 25 à 28     | 13   |
| 5     | 80   | 12    | 35   | 19    | 19   | 29 à 36     | 12   |
| 6     | 75   | 13    | 30   | 20    | 18   | 37 à 58     | 11   |
| 7     | 70   | 14    | 25   | 21    | 17   | 57 à 112    | 10   |
|       |      |       |      |       |      | 113 et plus | 8    |

- Un couple seul dans son épreuve, ou dans un regroupement, marque les points de la **2e place** au coefficient 0,7.
- Des couples ex æquo marquent les points de la place obtenue (article 17).
- Le cumul repart de zéro à chaque changement de partenaire.
- Le tableau officiel se contredit pour les places 57 et 58, citées sur deux lignes (11 et 10) : à faire préciser si le cas se présente.

**Dans l'app (#6)** : l'écran Carrière montre au danseur, et à lui seul, ce qu'il lui reste avant le niveau supérieur (`apps/backend/src/career/level-progress.util.ts`). Le calcul part des résultats et check-ins enregistrés au niveau actuel. Limites :

- le niveau n'est jamais changé automatiquement ;
- les points comptent depuis la création du couple dans l'app, faute de date d'accession au niveau avancé ;
- un résultat sans nombre de couples (`details.totalParticipants`) ne donne pas de points, et l'écran le dit ;
- seul le passeport du danseur est lu, jamais celui du partenaire ;
- le calendrier fédéral ne signale pas les critériums : on lit le sous-type saisi par l'organisateur, sinon le titre.

---

## 3. Reclassement (3.6)

Le **reclassement** permet de gérer les cas exceptionnels : le responsable technique peut proposer un niveau et effectuer une demande de **« Validation du niveau d'un couple »** selon la procédure de l'Article 5. Ce flux n'est pas encore implémenté (validation manuelle / workflow à définir).

---

## 4. Fichiers concernés

- **Backend**
  - `apps/backend/src/common/competition-level/` : niveau par discipline, double pratique (10 danses), libellés français des disciplines.
  - `apps/backend/src/common/level-accession/level-accession.util.ts` : plafonds 3.1–3.5, ordre des couleurs du passeport (solo).
  - `apps/backend/src/competitions/services/competition-query.utils.ts` : éligibilité partagée liste / détail.
  - `apps/backend/src/clubs/partnership-suggestion.util.ts` : niveau conseillé par discipline.
- **Schéma** : `User.competitionLevelLatin`, `User.competitionLevelStandard` (+ `competitionLevel` déprécié), `User.passportLevelLatin`, `User.passportLevelStandard` (enum `PassportLevel`).
