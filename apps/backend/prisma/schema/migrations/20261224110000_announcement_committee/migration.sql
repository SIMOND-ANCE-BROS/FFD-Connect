-- Announcements sent to the clubs of a committee (#648). Additive only.
-- AlterTable
ALTER TABLE "Announcement" ADD COLUMN "committeeId" TEXT,
ADD COLUMN "committeeName" TEXT;
