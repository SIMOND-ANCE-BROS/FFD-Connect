-- Every event of the federal calendar, with its type (#1443, ADR-0028).
ALTER TABLE "Workshop" ADD COLUMN "type" TEXT;
-- Only workshops were copied until now.
UPDATE "Workshop" SET "type" = 'Stage';
