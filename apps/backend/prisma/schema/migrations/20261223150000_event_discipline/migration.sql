-- #1024 (ADR-0026, step 3): discipline of an event, as a reference to the
-- catalog. Additive only (ADR-0017/0025): one nullable column, ignored by the
-- previous image, which keeps writing "category" alone. "category" stays the
-- source of truth until #1029.

-- AlterTable
ALTER TABLE "Event" ADD COLUMN "disciplineId" TEXT;

-- CreateIndex
CREATE INDEX "Event_disciplineId_idx" ON "Event"("disciplineId");

-- AddForeignKey
ALTER TABLE "Event" ADD CONSTRAINT "Event_disciplineId_fkey" FOREIGN KEY ("disciplineId") REFERENCES "Discipline"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- BACKFILL (#1024). Same mapping as eventDisciplineCode()
-- (src/disciplines/event-disciplines.ts), which the integration test
-- test/event-discipline-backfill.integration-spec.ts checks against this very
-- statement: "category" trimmed, lowercased, inner whitespace collapsed, then
-- matched against the known spellings. Any other value ("Solo Team") keeps a
-- NULL discipline. Idempotent: an event that has a discipline is left as is.
UPDATE "Event" e
SET "disciplineId" = d."id"
FROM "Discipline" d
WHERE e."disciplineId" IS NULL
  AND d."code" = CASE lower(regexp_replace(regexp_replace(e."category", '^\s+|\s+$', '', 'g'), '\s+', ' ', 'g'))
    WHEN 'latin' THEN 'LATIN'
    WHEN 'latine' THEN 'LATIN'
    WHEN 'latines' THEN 'LATIN'
    WHEN 'standard' THEN 'STANDARD'
    WHEN 'standards' THEN 'STANDARD'
    WHEN 'ten dance' THEN 'TEN_DANCE'
    WHEN 'ten dances' THEN 'TEN_DANCE'
    WHEN '10 danses' THEN 'TEN_DANCE'
    WHEN 'dix danses' THEN 'TEN_DANCE'
  END;
