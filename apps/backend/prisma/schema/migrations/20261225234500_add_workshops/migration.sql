-- Workshops of the federal calendar (#1344, ADR-0028).
CREATE TABLE "Workshop" (
    "id" TEXT NOT NULL,
    "ffdId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "startsAt" TIMESTAMP(3) NOT NULL,
    "endsAt" TIMESTAMP(3),
    "city" TEXT,
    "organizer" TEXT,
    "url" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Workshop_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "Workshop_ffdId_key" ON "Workshop"("ffdId");
CREATE INDEX "Workshop_startsAt_idx" ON "Workshop"("startsAt");
