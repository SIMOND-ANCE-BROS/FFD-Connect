-- #646: announcements sent by a club to its members share the table of the
-- back-office ones. Additive only (ADR-0017/0025): one nullable column, NULL
-- for an announcement sent from the back-office.

-- AlterTable
ALTER TABLE "Announcement" ADD COLUMN     "sentByClubId" TEXT;

-- CreateIndex
CREATE INDEX "Announcement_sentByClubId_createdAt_idx" ON "Announcement"("sentByClubId", "createdAt");

-- AddForeignKey
ALTER TABLE "Announcement" ADD CONSTRAINT "Announcement_sentByClubId_fkey" FOREIGN KEY ("sentByClubId") REFERENCES "Club"("id") ON DELETE CASCADE ON UPDATE CASCADE;
