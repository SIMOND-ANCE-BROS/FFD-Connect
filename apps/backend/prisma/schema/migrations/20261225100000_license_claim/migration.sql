-- #987: proof that a licence belongs to an account (ADR-0027).
-- Additive only (ADR-0017/0025): one new enum type, one new table.

-- CreateEnum
CREATE TYPE "LicenseClaimStatus" AS ENUM ('AWAITING_PROOF', 'PENDING', 'APPROVED', 'REJECTED');

-- CreateTable
CREATE TABLE "LicenseClaim" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "licenseNumber" TEXT NOT NULL,
    "status" "LicenseClaimStatus" NOT NULL DEFAULT 'AWAITING_PROOF',
    "documentPath" TEXT,
    "numberMatches" BOOLEAN,
    "nameMatches" BOOLEAN,
    "submittedAt" TIMESTAMP(3),
    "reviewedById" TEXT,
    "reviewedAt" TIMESTAMP(3),
    "decidedAutomatically" BOOLEAN NOT NULL DEFAULT false,
    "rejectionReason" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "LicenseClaim_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "LicenseClaim_userId_key" ON "LicenseClaim"("userId");

-- CreateIndex
CREATE INDEX "LicenseClaim_status_submittedAt_idx" ON "LicenseClaim"("status", "submittedAt");

-- CreateIndex
CREATE INDEX "LicenseClaim_reviewedById_idx" ON "LicenseClaim"("reviewedById");

-- AddForeignKey
ALTER TABLE "LicenseClaim" ADD CONSTRAINT "LicenseClaim_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LicenseClaim" ADD CONSTRAINT "LicenseClaim_reviewedById_fkey" FOREIGN KEY ("reviewedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

