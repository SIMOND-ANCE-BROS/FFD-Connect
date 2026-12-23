-- #647: season membership campaigns of a club (plans, memberships). Additive
-- only (ADR-0017/0025): three new tables, nothing read by the previous image.

-- CreateEnum
CREATE TYPE "ClubMembershipStatus" AS ENUM ('PENDING_PAYMENT', 'PAID');

-- CreateEnum
CREATE TYPE "ClubMembershipPaymentMethod" AS ENUM ('CASH', 'CHECK', 'TRANSFER', 'ONLINE');

-- CreateTable
CREATE TABLE "ClubMembershipCampaign" (
    "id" TEXT NOT NULL,
    "clubId" TEXT NOT NULL,
    "season" INTEGER NOT NULL,
    "isOpen" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ClubMembershipCampaign_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ClubMembershipPlan" (
    "id" TEXT NOT NULL,
    "campaignId" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "description" TEXT,
    "priceCents" INTEGER NOT NULL,
    "position" INTEGER NOT NULL,
    "archivedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ClubMembershipPlan_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ClubMembership" (
    "id" TEXT NOT NULL,
    "campaignId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "planId" TEXT,
    "planLabel" TEXT NOT NULL,
    "amountCents" INTEGER NOT NULL,
    "status" "ClubMembershipStatus" NOT NULL DEFAULT 'PENDING_PAYMENT',
    "paymentMethod" "ClubMembershipPaymentMethod" NOT NULL,
    "paidAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ClubMembership_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "ClubMembershipCampaign_clubId_season_key" ON "ClubMembershipCampaign"("clubId", "season");

-- CreateIndex
CREATE INDEX "ClubMembershipPlan_campaignId_position_idx" ON "ClubMembershipPlan"("campaignId", "position");

-- CreateIndex
CREATE INDEX "ClubMembership_campaignId_status_idx" ON "ClubMembership"("campaignId", "status");

-- CreateIndex
CREATE INDEX "ClubMembership_userId_idx" ON "ClubMembership"("userId");

-- CreateIndex
CREATE INDEX "ClubMembership_planId_idx" ON "ClubMembership"("planId");

-- CreateIndex
CREATE UNIQUE INDEX "ClubMembership_campaignId_userId_key" ON "ClubMembership"("campaignId", "userId");

-- AddForeignKey
ALTER TABLE "ClubMembershipCampaign" ADD CONSTRAINT "ClubMembershipCampaign_clubId_fkey" FOREIGN KEY ("clubId") REFERENCES "Club"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ClubMembershipPlan" ADD CONSTRAINT "ClubMembershipPlan_campaignId_fkey" FOREIGN KEY ("campaignId") REFERENCES "ClubMembershipCampaign"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ClubMembership" ADD CONSTRAINT "ClubMembership_campaignId_fkey" FOREIGN KEY ("campaignId") REFERENCES "ClubMembershipCampaign"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ClubMembership" ADD CONSTRAINT "ClubMembership_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ClubMembership" ADD CONSTRAINT "ClubMembership_planId_fkey" FOREIGN KEY ("planId") REFERENCES "ClubMembershipPlan"("id") ON DELETE SET NULL ON UPDATE CASCADE;
