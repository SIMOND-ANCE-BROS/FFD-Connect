-- #1024 (ADR-0026, step 3): the server now reads a dancer's disciplines and
-- levels from "UserDiscipline". Data only, no schema change: the previous
-- image keeps reading and writing the legacy "User" columns (ADR-0017/0025).
--
-- RESYNC. The legacy columns are still the source of truth, so every sport
-- dance row is recomputed from them before the first read: rows missing after
-- a rollback to a revision without the dual write, or left behind by a script
-- that writes the columns alone. Same rules as deriveUserDisciplines()
-- (src/disciplines/user-disciplines.sync.ts), checked by
-- test/user-discipline-resync.integration-spec.ts against this very
-- statement. Unlike the backfill of 20261125130000_user_discipline, a row that
-- differs is corrected and a row the columns do not stand for is removed.
-- Rows of other domains are never touched. Idempotent: a second run writes
-- nothing.
WITH raw AS (
    SELECT
        u."id" AS "userId",
        CASE regexp_replace(public.ffd_search_fold(u."category"), '[^a-z0-9]', '', 'g')
            WHEN 'latin' THEN 'Latin'
            WHEN 'latins' THEN 'Latin'
            WHEN 'latine' THEN 'Latin'
            WHEN 'latines' THEN 'Latin'
            WHEN 'standard' THEN 'Standard'
            WHEN 'standards' THEN 'Standard'
            WHEN 'tendance' THEN 'Ten Dance'
            WHEN 'tendances' THEN 'Ten Dance'
            WHEN '10dance' THEN 'Ten Dance'
            WHEN '10dances' THEN 'Ten Dance'
            WHEN '10danse' THEN 'Ten Dance'
            WHEN '10danses' THEN 'Ten Dance'
            WHEN 'dixdanses' THEN 'Ten Dance'
        END AS declared,
        u."passportLevelLatin" AS "passportLatin",
        u."passportLevelStandard" AS "passportStandard",
        NULLIF(regexp_replace(u."competitionLevelLatin", '^\s+|\s+$', '', 'g'), '') AS "competitionLatin",
        NULLIF(regexp_replace(u."competitionLevelStandard", '^\s+|\s+$', '', 'g'), '') AS "competitionStandard",
        NULLIF(regexp_replace(u."competitionLevel", '^\s+|\s+$', '', 'g'), '') AS "competitionLegacy"
    FROM "User" u
),
-- toCompetitionLevel(): only the four levels are valid.
checked AS (
    SELECT
        raw.*,
        CASE
            WHEN "competitionLatin" IN ('Débutant', 'Intermédiaire', 'Avancé', 'International')
              OR "competitionStandard" IN ('Débutant', 'Intermédiaire', 'Avancé', 'International')
            THEN NULL
            WHEN "competitionLegacy" IN ('Débutant', 'Intermédiaire', 'Avancé', 'International')
            THEN "competitionLegacy"
        END AS legacy
    FROM raw
),
src AS (
    SELECT
        "userId",
        declared,
        "passportLatin",
        "passportStandard",
        CASE WHEN legacy IS NOT NULL AND declared IS DISTINCT FROM 'Standard'
             THEN legacy ELSE "competitionLatin" END AS "competitionLatin",
        CASE WHEN legacy IS NOT NULL AND declared IS DISTINCT FROM 'Latin'
             THEN legacy ELSE "competitionStandard" END AS "competitionStandard"
    FROM checked
),
wanted AS (
    SELECT "userId", 'LATIN' AS code, "passportLatin" AS "passportLevel", "competitionLatin" AS "competitionLevel",
           COALESCE(declared = 'Latin', false) AS "primary"
    FROM src
    WHERE declared IN ('Latin', 'Ten Dance') OR "passportLatin" IS NOT NULL OR "competitionLatin" IS NOT NULL
    UNION ALL
    SELECT "userId", 'STANDARD', "passportStandard", "competitionStandard",
           COALESCE(declared = 'Standard', false)
    FROM src
    WHERE declared IN ('Standard', 'Ten Dance') OR "passportStandard" IS NOT NULL OR "competitionStandard" IS NOT NULL
    UNION ALL
    SELECT "userId", 'TEN_DANCE', NULL::"PassportLevel", NULL, true
    FROM src
    WHERE declared = 'Ten Dance'
),
target AS (
    SELECT w."userId", d."id" AS "disciplineId", w."passportLevel", w."competitionLevel", w."primary"
    FROM wanted w
    JOIN "Discipline" d ON d."code" = w.code
),
removed AS (
    DELETE FROM "UserDiscipline" ud
    USING "Discipline" d
    WHERE d."id" = ud."disciplineId"
      AND d."code" IN ('LATIN', 'STANDARD', 'TEN_DANCE')
      AND NOT EXISTS (
          SELECT 1 FROM target t
          WHERE t."userId" = ud."userId" AND t."disciplineId" = ud."disciplineId"
      )
)
INSERT INTO "UserDiscipline" AS ud ("id", "userId", "disciplineId", "passportLevel", "competitionLevel", "primary", "updatedAt")
SELECT gen_random_uuid()::text, t."userId", t."disciplineId", t."passportLevel", t."competitionLevel", t."primary", CURRENT_TIMESTAMP
FROM target t
ON CONFLICT ("userId", "disciplineId") DO UPDATE
SET "passportLevel" = EXCLUDED."passportLevel",
    "competitionLevel" = EXCLUDED."competitionLevel",
    "primary" = EXCLUDED."primary",
    "updatedAt" = EXCLUDED."updatedAt"
WHERE (ud."passportLevel", ud."competitionLevel", ud."primary")
   IS DISTINCT FROM (EXCLUDED."passportLevel", EXCLUDED."competitionLevel", EXCLUDED."primary");
