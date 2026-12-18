-- #875: couple request made by a licensee (partner by exact licence number,
-- then the requester's club validates). Additive only (ADR-0017): one new
-- enum and two new tables, nothing read by the previous image. The partial
-- unique index keeps one OPEN request per requester and typed number.

-- CreateEnum
CREATE TYPE "PartnerRequestStatus" AS ENUM ('PENDING_PARTNER', 'PENDING_CLUB', 'ACCEPTED', 'DECLINED_BY_PARTNER', 'REJECTED_BY_CLUB', 'CANCELLED');

-- CreateTable
CREATE TABLE "PartnerRequest" (
    "id" TEXT NOT NULL,
    "requesterId" TEXT NOT NULL,
    "partnerId" TEXT,
    "partnerLicenseNumber" TEXT NOT NULL,
    "clubId" TEXT NOT NULL,
    "status" "PartnerRequestStatus" NOT NULL DEFAULT 'PENDING_PARTNER',
    "partnershipId" TEXT,
    "partnerRespondedAt" TIMESTAMP(3),
    "clubRespondedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PartnerRequest_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "PartnerRequest_requesterId_idx" ON "PartnerRequest"("requesterId");

-- CreateIndex
CREATE INDEX "PartnerRequest_partnerId_idx" ON "PartnerRequest"("partnerId");

-- CreateIndex
CREATE INDEX "PartnerRequest_clubId_status_idx" ON "PartnerRequest"("clubId", "status");

-- CreateIndex
CREATE INDEX "PartnerRequest_partnershipId_idx" ON "PartnerRequest"("partnershipId");

-- CreateIndex
CREATE UNIQUE INDEX "PartnerRequest_open_number_key" ON "PartnerRequest"("requesterId", "partnerLicenseNumber") WHERE (status = ANY (ARRAY['PENDING_PARTNER'::"PartnerRequestStatus", 'PENDING_CLUB'::"PartnerRequestStatus"]));

-- AddForeignKey
ALTER TABLE "PartnerRequest" ADD CONSTRAINT "PartnerRequest_requesterId_fkey" FOREIGN KEY ("requesterId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PartnerRequest" ADD CONSTRAINT "PartnerRequest_partnerId_fkey" FOREIGN KEY ("partnerId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PartnerRequest" ADD CONSTRAINT "PartnerRequest_clubId_fkey" FOREIGN KEY ("clubId") REFERENCES "Club"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PartnerRequest" ADD CONSTRAINT "PartnerRequest_partnershipId_fkey" FOREIGN KEY ("partnershipId") REFERENCES "Partnership"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Minor-refusal counter (keyed by the requester only, no number stored).
-- CreateTable
CREATE TABLE "PartnerRequestRefusal" (
    "id" TEXT NOT NULL,
    "requesterId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PartnerRequestRefusal_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "PartnerRequestRefusal_requesterId_createdAt_idx" ON "PartnerRequestRefusal"("requesterId", "createdAt");

-- AddForeignKey
ALTER TABLE "PartnerRequestRefusal" ADD CONSTRAINT "PartnerRequestRefusal_requesterId_fkey" FOREIGN KEY ("requesterId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
