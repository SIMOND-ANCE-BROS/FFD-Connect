-- #648: history of the announcements sent from the back-office. Additive only
-- (ADR-0017/0025): one new table, unknown to the previous image.

-- CreateTable
CREATE TABLE "Announcement" (
    "id" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "disciplineCode" TEXT,
    "disciplineLabel" TEXT,
    "clubId" TEXT,
    "clubName" TEXT,
    "competitionId" TEXT,
    "competitionTitle" TEXT,
    "recipientCount" INTEGER NOT NULL,
    "pushCount" INTEGER,
    "sentById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Announcement_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Announcement_createdAt_idx" ON "Announcement"("createdAt");

-- CreateIndex
CREATE INDEX "Announcement_sentById_idx" ON "Announcement"("sentById");

-- AddForeignKey
ALTER TABLE "Announcement" ADD CONSTRAINT "Announcement_sentById_fkey" FOREIGN KEY ("sentById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
