-- #1025 (ADR-0026, step 4): disciplines taught by a club. Additive only
-- (ADR-0017/0025): one new table, nothing read by the previous image.

-- CreateTable
CREATE TABLE "ClubDiscipline" (
    "id" TEXT NOT NULL,
    "clubId" TEXT NOT NULL,
    "disciplineId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ClubDiscipline_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ClubDiscipline_disciplineId_idx" ON "ClubDiscipline"("disciplineId");

-- CreateIndex
CREATE UNIQUE INDEX "ClubDiscipline_clubId_disciplineId_key" ON "ClubDiscipline"("clubId", "disciplineId");

-- AddForeignKey
ALTER TABLE "ClubDiscipline" ADD CONSTRAINT "ClubDiscipline_clubId_fkey" FOREIGN KEY ("clubId") REFERENCES "Club"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ClubDiscipline" ADD CONSTRAINT "ClubDiscipline_disciplineId_fkey" FOREIGN KEY ("disciplineId") REFERENCES "Discipline"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- BACKFILL (#1025). The app only covered sport dance so far: every existing
-- club gets the disciplines of that domain. Idempotent.
INSERT INTO "ClubDiscipline" ("id", "clubId", "disciplineId")
SELECT gen_random_uuid()::text, c."id", d."id"
FROM "Club" c
CROSS JOIN "Discipline" d
JOIN "DanceDomain" dom ON dom."id" = d."domainId"
WHERE dom."code" = 'LATINES_STANDARDS' AND d."active"
ON CONFLICT ("clubId", "disciplineId") DO NOTHING;
