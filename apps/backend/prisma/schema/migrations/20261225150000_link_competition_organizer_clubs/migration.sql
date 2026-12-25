-- #625: the server now decides the organising club of a competition on
-- "organizerClubId" alone, no longer on the "organizer" label. Data only, no
-- schema change: the previous image reads linked rows the same way
-- (ADR-0017/0025).
--
-- Links the rows the removed label fallback still resolved, on every
-- environment, so that no club loses a competition: same statement as
-- 20261015210000_competition_organizer_club_id, i.e. the trimmed label equals
-- ONE club name ignoring case. A name shared by several clubs is never
-- guessed. Idempotent: only rows without a link are written.
UPDATE "Competition" AS c
SET "organizerClubId" = m."id"
FROM (
    SELECT lower(btrim("name")) AS "key", min("id") AS "id"
    FROM "Club"
    GROUP BY lower(btrim("name"))
    HAVING count(*) = 1
) AS m
WHERE c."organizerClubId" IS NULL
  AND c."organizer" IS NOT NULL
  AND lower(btrim(c."organizer")) = m."key";
