-- Android restore keys (#1557, ADR-0031). Additive: one new table, one
-- nullable column.
-- AlterTable
ALTER TABLE "RefreshToken" ADD COLUMN "lineageId" TEXT;

-- CreateIndex
CREATE INDEX "RefreshToken_lineageId_revoked_idx" ON "RefreshToken"("lineageId", "revoked");

-- CreateTable
CREATE TABLE "RestoreKey" (
    "id" TEXT NOT NULL,
    "credentialId" TEXT NOT NULL,
    "publicKey" BYTEA NOT NULL,
    "userId" TEXT NOT NULL,
    "familyId" TEXT NOT NULL,
    "lastUsedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "RestoreKey_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "RestoreKey_credentialId_key" ON "RestoreKey"("credentialId");

-- CreateIndex
CREATE UNIQUE INDEX "RestoreKey_familyId_key" ON "RestoreKey"("familyId");

-- CreateIndex
CREATE INDEX "RestoreKey_userId_idx" ON "RestoreKey"("userId");

-- AddForeignKey
ALTER TABLE "RestoreKey" ADD CONSTRAINT "RestoreKey_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
