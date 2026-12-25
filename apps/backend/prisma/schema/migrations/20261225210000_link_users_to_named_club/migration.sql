-- #625: a licence only names a club, so accounts opened with one carried
-- "clubName" without "clubId", and the club never saw them in its lists. The
-- server now sets the link when the licence is linked; this catches up the
-- existing accounts. Data only, no schema change: the previous image reads
-- linked accounts the same way (ADR-0017/0025).
--
-- The trimmed name must equal ONE club name ignoring case, and that club must
-- be active: the rule the server applies (resolveActiveClubByName). A name
-- shared by several clubs is never guessed. Idempotent: only accounts without
-- a link are written.
UPDATE "User" AS u
SET "clubId" = m."id"
FROM (
    SELECT lower(btrim("name")) AS "key", min("id") AS "id"
    FROM "Club"
    GROUP BY lower(btrim("name"))
    HAVING count(*) = 1 AND bool_and("disabledAt" IS NULL)
) AS m
WHERE u."clubId" IS NULL
  AND u."clubName" IS NOT NULL
  AND lower(btrim(u."clubName")) = m."key";
