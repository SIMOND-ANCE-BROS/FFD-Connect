/** TEMPORARY (#1178): fictitious data for the simulator journeys. */
import "dotenv/config";
import { PrismaClient } from "@prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";
import { Pool } from "pg";

const pool = new Pool({ connectionString: process.env.DATABASE_URL });
const prisma = new PrismaClient({ adapter: new PrismaPg(pool) });

const DANCES: [string, number][] = [
  ["Valse Lente", 29],
  ["Tango", 32],
  ["Valse Viennoise", 59],
  ["Slow Fox", 29],
  ["Quickstep", 51],
  ["Samba", 51],
  ["Cha-Cha-Cha", 31],
  ["Rumba", 26],
  ["Paso Doble", 61],
  ["Jive", 43],
];

async function main() {
  const validUntil = new Date(Date.now() + 200 * 86_400_000);
  const base = await prisma.user.findUniqueOrThrow({
    where: { email: "test.e2e@ffd.com" },
    select: { password: true, clubId: true, clubName: true },
  });
  for (const [email, firstName] of [
    ["preuve.e2e@ffd.com", "Preuve"],
    ["visage.e2e@ffd.com", "Visage"],
    ["visage2.e2e@ffd.com", "Visagedeux"],
  ]) {
    await prisma.user.create({
      data: {
        ...base,
        email,
        emailNormalized: email,
        role: "LICENSEE",
        firstName,
        lastName: "Essai",
      },
    });
  }
  for (const number of ["FFD-T-RELEASED1", "FFD-T-RELEASED2"]) {
    await prisma.license.create({
      data: {
        number,
        validUntil,
        category: "Latin",
        clubName: "E2E Test Club",
        releasedAt: new Date(),
      },
    });
  }
  for (const n of ["1", "2", "ok"]) {
    await prisma.track.create({
      data: {
        sourceKey: `trial-samba-${n}`,
        filename: `trial-samba-${n}.mp3`,
        title: `Autre samba ${n}`,
        artist: "FFD Test",
        style: "Samba",
        bpm: 51,
        rawBpm: 102,
        status: "READY",
      },
    });
  }
  await prisma.user.update({
    where: { email: "test.e2e@ffd.com" },
    data: {
      ageGroup: "Adultes",
      birthDate: new Date("1995-05-05"),
      category: "Latines",
    },
  });
  // #1328: the demonstration account next to a plain administrator.
  await prisma.user.create({
    data: {
      ...base,
      email: "demo.e2e@ffd.com",
      emailNormalized: "demo.e2e@ffd.com",
      role: "ADMIN",
      firstName: "Demo",
      lastName: "Essai",
      isStoreReview: true,
    },
  });
  const samba = await prisma.track.findFirstOrThrow({
    where: { sourceKey: "trial-samba-1" },
    select: { id: true },
  });
  for (const n of [1, 2, 3]) {
    await prisma.trackCorrection.create({
      data: {
        trackId: samba.id,
        reason: "OTHER",
        proposedTitle: `Titre propose ${n}`,
        message: "Essai",
      },
    });
  }
  const day = (n: number) => new Date(Date.now() + n * 86_400_000);
  await prisma.competition.create({
    data: {
      title: "Trophée Rappel",
      date: day(30),
      location: "Lyon",
      status: "UPCOMING",
      registrationDeadline: day(20),
      events: {
        create: [
          {
            category: "Latin",
            ageGroup: "Adultes",
            eventType: "COUPLE",
            eventKind: "CLASSIFICATRICE",
          },
        ],
      },
    },
  });
  for (const [style, bpm] of DANCES) {
    const key = `trial-${style.toLowerCase().replace(/ /g, "-")}`;
    await prisma.track.create({
      data: {
        sourceKey: key,
        filename: `${key}.mp3`,
        title: `Essai ${style}`,
        artist: "FFD Test",
        style,
        bpm,
        rawBpm: bpm,
        status: "READY",
      },
    });
  }
  const club = await prisma.club.findFirstOrThrow({ select: { id: true } });
  void club;
  const me = await prisma.user.findUniqueOrThrow({
    where: { email: "test.e2e@ffd.com" },
    select: { id: true },
  });
  const summer = new Date(`${new Date().getFullYear() + 1}-07-10T22:00:00Z`);
  for (const [title, date, status, reg, id] of [
    ["Rappel Confirme", day(2), "UPCOMING", "CONFIRMED", "r-conf"],
    ["Rappel Attente", day(3), "UPCOMING", "PENDING", "r-att"],
    ["Rappel Annule", day(4), "CANCELLED", "CONFIRMED", "r-ann"],
    ["Rappel Ete", summer, "UPCOMING", "CONFIRMED", "r-ete"],
  ] as const) {
    await prisma.competition.create({
      data: {
        title,
        date,
        location: "Salle inventee",
        status,
        events: {
          create: [
            {
              category: "Latin",
              ageGroup: "Adultes",
              eventType: "COUPLE",
              eventKind: "CLASSIFICATRICE",
              registrations: {
                create: [
                  { id, userId: me.id, partnerName: "Essai", status: reg },
                ],
              },
            },
          ],
        },
      },
    });
  }
  await prisma.workshop.create({
    data: {
      ffdId: "essai-1",
      title: "Stage Latines Invente",
      type: "Stage",
      startsAt: new Date(
        new Date(day(10)).toISOString().slice(0, 10) + "T23:00:00Z",
      ),
      endsAt: new Date(
        new Date(day(12)).toISOString().slice(0, 10) + "T23:00:00Z",
      ),
      city: "DIJON",
      organizer: "Club invente",
      url: "https://example.org/stage",
    },
  });
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
