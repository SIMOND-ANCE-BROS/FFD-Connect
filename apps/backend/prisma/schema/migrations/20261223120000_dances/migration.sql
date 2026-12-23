-- #1028 (ADR-0026): dances of the music player, attached to a discipline of the
-- catalog, with their tempo rules. Additive only (ADR-0017/0025): one new
-- table, nothing read by the previous image.

-- CreateTable
CREATE TABLE "Dance" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "disciplineId" TEXT NOT NULL,
    "position" INTEGER NOT NULL,
    "bpmMin" INTEGER NOT NULL,
    "bpmMax" INTEGER NOT NULL,
    "beatsPerMeasure" INTEGER NOT NULL,
    "keywords" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "aliases" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Dance_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Dance_code_key" ON "Dance"("code");

-- CreateIndex
CREATE INDEX "Dance_disciplineId_idx" ON "Dance"("disciplineId");

-- AddForeignKey
ALTER TABLE "Dance" ADD CONSTRAINT "Dance_disciplineId_fkey" FOREIGN KEY ("disciplineId") REFERENCES "Discipline"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- The ten dances of sport dance, with the ranges and measures the code used
-- until now (tracks/bpm.service.ts), so that conversions do not change.
-- Idempotent: a row already present (same code) is left untouched.
INSERT INTO "Dance" ("id", "code", "label", "disciplineId", "position", "bpmMin", "bpmMax", "beatsPerMeasure", "keywords", "aliases", "updatedAt")
SELECT gen_random_uuid()::text, v.code, v.label, d."id", v.position, v.bpm_min, v.bpm_max, v.beats, v.keywords, v.aliases, CURRENT_TIMESTAMP
FROM (
    VALUES
        ('VALSE_LENTE', 'Valse Lente', 'STANDARD', 1, 78, 98, 3, ARRAY['valselente', 'valseanglaise', 'slowwaltz']::TEXT[], ARRAY['waltz', 'valse']::TEXT[]),
        ('TANGO', 'Tango', 'STANDARD', 2, 115, 140, 4, ARRAY['tango']::TEXT[], ARRAY[]::TEXT[]),
        ('VALSE_VIENNOISE', 'Valse Viennoise', 'STANDARD', 3, 168, 190, 3, ARRAY['vienn', 'valserapide']::TEXT[], ARRAY[]::TEXT[]),
        ('QUICKSTEP', 'Quickstep', 'STANDARD', 4, 188, 220, 4, ARRAY['quickstep']::TEXT[], ARRAY[]::TEXT[]),
        ('SLOW_FOX', 'Slow Fox', 'STANDARD', 5, 100, 128, 4, ARRAY['slowfox', 'foxtrot']::TEXT[], ARRAY['fox']::TEXT[]),
        ('SAMBA', 'Samba', 'LATIN', 1, 90, 115, 2, ARRAY['samba']::TEXT[], ARRAY[]::TEXT[]),
        ('CHA_CHA', 'Cha-cha', 'LATIN', 2, 115, 140, 4, ARRAY['chacha']::TEXT[], ARRAY[]::TEXT[]),
        ('RUMBA', 'Rumba', 'LATIN', 3, 95, 115, 4, ARRAY['rumba']::TEXT[], ARRAY[]::TEXT[]),
        ('PASO_DOBLE', 'Paso Doble', 'LATIN', 4, 110, 130, 2, ARRAY['paso']::TEXT[], ARRAY[]::TEXT[]),
        ('JIVE', 'Jive', 'LATIN', 5, 158, 186, 4, ARRAY['jive']::TEXT[], ARRAY[]::TEXT[])
) AS v(code, label, discipline, position, bpm_min, bpm_max, beats, keywords, aliases)
JOIN "Discipline" d ON d."code" = v.discipline
ON CONFLICT ("code") DO NOTHING;
