-- #566: accent- and case-insensitive text search and column filters of the
-- back-office lists. Additive only (ADR-0017/0025) and safe to replay: every
-- statement is IF NOT EXISTS / OR REPLACE. The previous image neither reads
-- nor writes the new columns (generated, filled by PostgreSQL), so a rollback
-- keeps working.
--
-- Azure Database for PostgreSQL: unaccent and pg_trgm must be allowed in the
-- server parameter `azure.extensions` (done for staging and prod, decision of
-- 2026-12-17). Runbook: docs/exploitation/deploiement-azure.md.

CREATE EXTENSION IF NOT EXISTS unaccent WITH SCHEMA public;
CREATE EXTENSION IF NOT EXISTS pg_trgm WITH SCHEMA public;

-- lower(unaccent(text)) with an explicit dictionary and schema: unaccent() alone
-- is STABLE (it depends on search_path), and a generated column or an index
-- needs an IMMUTABLE expression. The Greek final sigma ς becomes σ: lower()
-- turns Σ into σ wherever it stands, while a typed or stored word ends in ς.
-- The backend folds search values the same way
-- (src/common/list-filters/search-fold.ts).
CREATE OR REPLACE FUNCTION public.ffd_search_fold(value TEXT) RETURNS TEXT
  LANGUAGE sql IMMUTABLE STRICT PARALLEL SAFE
  AS $$ SELECT translate(lower(public.unaccent('public.unaccent'::regdictionary, value)), 'ς', 'σ') $$;

-- AlterTable: folded copies of the searchable text columns of "User"
ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "firstNameSearch" TEXT GENERATED ALWAYS AS (public.ffd_search_fold("firstName")) STORED;
ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "lastNameSearch" TEXT GENERATED ALWAYS AS (public.ffd_search_fold("lastName")) STORED;
ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "clubNameSearch" TEXT GENERATED ALWAYS AS (public.ffd_search_fold("clubName")) STORED;
ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "categorySearch" TEXT GENERATED ALWAYS AS (public.ffd_search_fold("category")) STORED;
ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "ageGroupSearch" TEXT GENERATED ALWAYS AS (public.ffd_search_fold("ageGroup")) STORED;

-- AlterTable: folded copies of the searchable text columns of "Club"
ALTER TABLE "Club" ADD COLUMN IF NOT EXISTS "nameSearch" TEXT GENERATED ALWAYS AS (public.ffd_search_fold("name")) STORED;

-- AlterTable: folded copies of the searchable text columns of "Track"
ALTER TABLE "Track" ADD COLUMN IF NOT EXISTS "titleSearch" TEXT GENERATED ALWAYS AS (public.ffd_search_fold("title")) STORED;
ALTER TABLE "Track" ADD COLUMN IF NOT EXISTS "artistSearch" TEXT GENERATED ALWAYS AS (public.ffd_search_fold("artist")) STORED;
ALTER TABLE "Track" ADD COLUMN IF NOT EXISTS "styleSearch" TEXT GENERATED ALWAYS AS (public.ffd_search_fold("style")) STORED;

-- AlterTable: folded copies of the searchable text columns of "TrackCorrection"
ALTER TABLE "TrackCorrection" ADD COLUMN IF NOT EXISTS "messageSearch" TEXT GENERATED ALWAYS AS (public.ffd_search_fold("message")) STORED;

-- AlterTable: folded copies of the searchable text columns of "Competition"
ALTER TABLE "Competition" ADD COLUMN IF NOT EXISTS "titleSearch" TEXT GENERATED ALWAYS AS (public.ffd_search_fold("title")) STORED;
ALTER TABLE "Competition" ADD COLUMN IF NOT EXISTS "organizerSearch" TEXT GENERATED ALWAYS AS (public.ffd_search_fold("organizer")) STORED;

-- CreateIndex: trigram indexes, usable by ILIKE '%…%' (contains / starts with)
CREATE INDEX IF NOT EXISTS "User_firstNameSearch_idx" ON "User" USING GIN ("firstNameSearch" gin_trgm_ops);
CREATE INDEX IF NOT EXISTS "User_lastNameSearch_idx" ON "User" USING GIN ("lastNameSearch" gin_trgm_ops);
CREATE INDEX IF NOT EXISTS "User_clubNameSearch_idx" ON "User" USING GIN ("clubNameSearch" gin_trgm_ops);
CREATE INDEX IF NOT EXISTS "Club_nameSearch_idx" ON "Club" USING GIN ("nameSearch" gin_trgm_ops);
CREATE INDEX IF NOT EXISTS "Track_titleSearch_idx" ON "Track" USING GIN ("titleSearch" gin_trgm_ops);
CREATE INDEX IF NOT EXISTS "Track_artistSearch_idx" ON "Track" USING GIN ("artistSearch" gin_trgm_ops);
CREATE INDEX IF NOT EXISTS "User_email_trgm_idx" ON "User" USING GIN ("email" gin_trgm_ops);
