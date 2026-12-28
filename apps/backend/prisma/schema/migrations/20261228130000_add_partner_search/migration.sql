-- Partner search between adult licensees (#8). Additive: new tables, new enum
-- types and two values added to NotificationType.
-- CreateEnum
CREATE TYPE "PartnerSearchStyle" AS ENUM ('LATIN', 'STANDARD');

-- CreateEnum
CREATE TYPE "PartnerSearchRole" AS ENUM ('LEADER', 'FOLLOWER', 'BOTH');

-- CreateEnum
CREATE TYPE "PartnerSearchGoal" AS ENUM ('COMPETITION', 'LEISURE');

-- CreateEnum
CREATE TYPE "PartnerSearchPhotoStatus" AS ENUM ('PENDING', 'APPROVED', 'REJECTED');

-- CreateEnum
CREATE TYPE "PartnerSearchReportReason" AS ENUM ('INAPPROPRIATE_PHOTO', 'INAPPROPRIATE_MESSAGE', 'HARASSMENT', 'FALSE_PROFILE', 'MINOR', 'OTHER');

-- CreateEnum
CREATE TYPE "PartnerSearchReportStatus" AS ENUM ('OPEN', 'DISMISSED', 'SUSPENDED');

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "NotificationType" ADD VALUE 'PARTNER_SEARCH';
ALTER TYPE "NotificationType" ADD VALUE 'PARTNER_SEARCH_TO_REVIEW';

-- CreateTable
CREATE TABLE "PartnerSearchProfile" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "visible" BOOLEAN NOT NULL DEFAULT true,
    "styles" "PartnerSearchStyle"[],
    "danceRole" "PartnerSearchRole" NOT NULL,
    "seekingRole" "PartnerSearchRole" NOT NULL,
    "goal" "PartnerSearchGoal" NOT NULL,
    "heightCm" INTEGER NOT NULL,
    "minHeightCm" INTEGER,
    "maxHeightCm" INTEGER,
    "region" TEXT NOT NULL,
    "about" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PartnerSearchProfile_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PartnerSearchPhoto" (
    "id" TEXT NOT NULL,
    "profileId" TEXT NOT NULL,
    "filePath" TEXT,
    "status" "PartnerSearchPhotoStatus" NOT NULL DEFAULT 'PENDING',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "reviewedAt" TIMESTAMP(3),

    CONSTRAINT "PartnerSearchPhoto_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PartnerSearchChoice" (
    "id" TEXT NOT NULL,
    "fromUserId" TEXT NOT NULL,
    "toUserId" TEXT NOT NULL,
    "liked" BOOLEAN NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PartnerSearchChoice_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PartnerSearchMatch" (
    "id" TEXT NOT NULL,
    "userAId" TEXT NOT NULL,
    "userBId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastActivityAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "closedById" TEXT,
    "closedAt" TIMESTAMP(3),

    CONSTRAINT "PartnerSearchMatch_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PartnerSearchMessage" (
    "id" TEXT NOT NULL,
    "matchId" TEXT NOT NULL,
    "senderId" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "readAt" TIMESTAMP(3),

    CONSTRAINT "PartnerSearchMessage_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PartnerSearchBlock" (
    "id" TEXT NOT NULL,
    "blockerId" TEXT NOT NULL,
    "blockedId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PartnerSearchBlock_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PartnerSearchReport" (
    "id" TEXT NOT NULL,
    "reporterId" TEXT,
    "reportedId" TEXT NOT NULL,
    "reason" "PartnerSearchReportReason" NOT NULL,
    "comment" TEXT,
    "messages" JSONB,
    "status" "PartnerSearchReportStatus" NOT NULL DEFAULT 'OPEN',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "reviewedAt" TIMESTAMP(3),

    CONSTRAINT "PartnerSearchReport_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PartnerSearchSuspension" (
    "userId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PartnerSearchSuspension_pkey" PRIMARY KEY ("userId")
);

-- CreateIndex
CREATE UNIQUE INDEX "PartnerSearchProfile_userId_key" ON "PartnerSearchProfile"("userId");

-- CreateIndex
CREATE INDEX "PartnerSearchProfile_visible_updatedAt_idx" ON "PartnerSearchProfile"("visible", "updatedAt");

-- CreateIndex
CREATE INDEX "PartnerSearchPhoto_profileId_idx" ON "PartnerSearchPhoto"("profileId");

-- CreateIndex
CREATE INDEX "PartnerSearchPhoto_status_createdAt_idx" ON "PartnerSearchPhoto"("status", "createdAt");

-- CreateIndex
CREATE INDEX "PartnerSearchChoice_toUserId_idx" ON "PartnerSearchChoice"("toUserId");

-- CreateIndex
CREATE UNIQUE INDEX "PartnerSearchChoice_fromUserId_toUserId_key" ON "PartnerSearchChoice"("fromUserId", "toUserId");

-- CreateIndex
CREATE INDEX "PartnerSearchMatch_userBId_idx" ON "PartnerSearchMatch"("userBId");

-- CreateIndex
CREATE INDEX "PartnerSearchMatch_lastActivityAt_idx" ON "PartnerSearchMatch"("lastActivityAt");

-- CreateIndex
CREATE INDEX "PartnerSearchMatch_closedAt_idx" ON "PartnerSearchMatch"("closedAt");

-- CreateIndex
CREATE UNIQUE INDEX "PartnerSearchMatch_userAId_userBId_key" ON "PartnerSearchMatch"("userAId", "userBId");

-- CreateIndex
CREATE INDEX "PartnerSearchMessage_matchId_createdAt_idx" ON "PartnerSearchMessage"("matchId", "createdAt");

-- CreateIndex
CREATE INDEX "PartnerSearchMessage_senderId_idx" ON "PartnerSearchMessage"("senderId");

-- CreateIndex
CREATE INDEX "PartnerSearchBlock_blockedId_idx" ON "PartnerSearchBlock"("blockedId");

-- CreateIndex
CREATE UNIQUE INDEX "PartnerSearchBlock_blockerId_blockedId_key" ON "PartnerSearchBlock"("blockerId", "blockedId");

-- CreateIndex
CREATE INDEX "PartnerSearchReport_status_createdAt_idx" ON "PartnerSearchReport"("status", "createdAt");

-- CreateIndex
CREATE INDEX "PartnerSearchReport_reporterId_idx" ON "PartnerSearchReport"("reporterId");

-- CreateIndex
CREATE INDEX "PartnerSearchReport_reportedId_idx" ON "PartnerSearchReport"("reportedId");

-- AddForeignKey
ALTER TABLE "PartnerSearchProfile" ADD CONSTRAINT "PartnerSearchProfile_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PartnerSearchPhoto" ADD CONSTRAINT "PartnerSearchPhoto_profileId_fkey" FOREIGN KEY ("profileId") REFERENCES "PartnerSearchProfile"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PartnerSearchChoice" ADD CONSTRAINT "PartnerSearchChoice_fromUserId_fkey" FOREIGN KEY ("fromUserId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PartnerSearchChoice" ADD CONSTRAINT "PartnerSearchChoice_toUserId_fkey" FOREIGN KEY ("toUserId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PartnerSearchMatch" ADD CONSTRAINT "PartnerSearchMatch_userAId_fkey" FOREIGN KEY ("userAId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PartnerSearchMatch" ADD CONSTRAINT "PartnerSearchMatch_userBId_fkey" FOREIGN KEY ("userBId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PartnerSearchMessage" ADD CONSTRAINT "PartnerSearchMessage_matchId_fkey" FOREIGN KEY ("matchId") REFERENCES "PartnerSearchMatch"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PartnerSearchMessage" ADD CONSTRAINT "PartnerSearchMessage_senderId_fkey" FOREIGN KEY ("senderId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PartnerSearchBlock" ADD CONSTRAINT "PartnerSearchBlock_blockerId_fkey" FOREIGN KEY ("blockerId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PartnerSearchBlock" ADD CONSTRAINT "PartnerSearchBlock_blockedId_fkey" FOREIGN KEY ("blockedId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PartnerSearchReport" ADD CONSTRAINT "PartnerSearchReport_reporterId_fkey" FOREIGN KEY ("reporterId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PartnerSearchReport" ADD CONSTRAINT "PartnerSearchReport_reportedId_fkey" FOREIGN KEY ("reportedId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PartnerSearchSuspension" ADD CONSTRAINT "PartnerSearchSuspension_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

