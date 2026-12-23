-- Comité organisateur d'une compétition (#649). Additif, facultatif.
ALTER TABLE "Competition" ADD COLUMN     "organizerCommitteeId" TEXT;

-- CreateIndex
CREATE INDEX "Competition_organizerCommitteeId_idx" ON "Competition"("organizerCommitteeId");

-- AddForeignKey
ALTER TABLE "Competition" ADD CONSTRAINT "Competition_organizerCommitteeId_fkey" FOREIGN KEY ("organizerCommitteeId") REFERENCES "Committee"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
