-- The library is read by (createdAt, id): an import shares its createdAt, so
-- the former index left thousands of rows to sort for one page.
CREATE INDEX "Track_createdAt_id_idx" ON "Track"("createdAt", "id");

DROP INDEX "Track_createdAt_idx";
