import { Prisma, PrismaClient } from "@prisma/client";
import {
  registrationEventBibSelect,
  registrationEventHolderSelect,
  partnerCoupleResultSelect,
  registrationPartnerNameSelect,
  userNameSelect,
} from "../utils/prisma-selects";
import {
  isUsableBib,
  personNameMatches,
  readParticipantLabel,
  scrubParticipantLabel,
} from "./partner-name-scrub.utils";

/**
 * Bound of each read below: a licensee takes part in a few dozen events a
 * season. Hitting it is logged (rows beyond keep the name).
 */
export const MAX_PARTNER_SCRUB_ROWS = 1000;

/**
 * Droit à l'effacement (#395) : copies du NOM de la personne supprimée chez
 * un tiers, sans identifiant qui les relie à elle.
 *
 * 1. Inscription du partenaire créée par l'import historique
 *    (`partnerName` sans `partnerUserId`) : retrouvée par le couple — même
 *    épreuve, même dossard qu'une inscription de la personne — puis confirmée
 *    par le nom ; `partnerName` → null. Les inscriptions liées par
 *    `partnerUserId` sont traitées par AccountDeletionService.
 *    Sans dossard commun (nom saisi à la main), seules les inscriptions des
 *    personnes avec qui elle a formé un couple (`Partnership`, même terminé)
 *    sont retenues : un homonyme inconnu d'elle n'est pas touché.
 * 2. Résultat de couple rattaché au partenaire (l'import crée une ligne par
 *    couple, au nom du premier membre reconnu) : retrouvé par épreuve +
 *    dossard, ou par l'inscription du partenaire qui la nomme ; seule la
 *    moitié du libellé `details.participant` qui la nomme est remplacée par
 *    « Partenaire supprimé ». Aussi retrouvé par `partnerUserId` quand
 *    l'import a reconnu la personne comme second membre (#652). La ligne et
 *    son classement restent (ils
 *    appartiennent aussi au partenaire). Un libellé où aucune moitié ne la
 *    nomme n'est pas touché (pas de devinette).
 *
 * Lectures AVANT la transaction (ses propres inscriptions y sont supprimées) ;
 * renvoie les écritures à ajouter à la transaction de suppression, et les
 * compétitions dont un résultat est réécrit (cache Redis des résultats à
 * invalider après la transaction).
 */
export interface PartnerNameScrub {
  ops: Prisma.PrismaPromise<unknown>[];
  competitionIds: string[];
}

/** Prisma delegates the scrub reads and writes (PrismaService or a script client). */
export type PartnerNameScrubPrisma = Pick<
  PrismaClient,
  "user" | "registration" | "result" | "partnership"
>;

/** Where the cap warning goes (Nest Logger, or console in a script). */
export interface PartnerNameScrubLogger {
  warn(message: string): void;
}

export async function buildPartnerNameScrubOps(
  prisma: PartnerNameScrubPrisma,
  userId: string,
  logger: PartnerNameScrubLogger,
): Promise<PartnerNameScrub> {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: userNameSelect,
  });
  if (!user) return { ops: [], competitionIds: [] };

  const [own, asPartner, partnerships] = await Promise.all([
    prisma.registration.findMany({
      where: { userId },
      select: registrationEventBibSelect,
      take: MAX_PARTNER_SCRUB_ROWS,
    }),
    prisma.registration.findMany({
      where: { partnerUserId: userId },
      select: registrationEventHolderSelect,
      take: MAX_PARTNER_SCRUB_ROWS,
    }),
    prisma.partnership.findMany({
      where: { OR: [{ user1Id: userId }, { user2Id: userId }] },
      select: { user1Id: true, user2Id: true },
      take: MAX_PARTNER_SCRUB_ROWS,
    }),
  ]);
  const partnerIds = [
    ...new Set(
      partnerships.map((p) => (p.user1Id === userId ? p.user2Id : p.user1Id)),
    ),
  ];
  const couples = own.flatMap((r) =>
    isUsableBib(r.bibNumber) ? [{ eventId: r.eventId, bib: r.bibNumber }] : [],
  );

  const legacyPartnerRegistrations =
    couples.length + partnerIds.length === 0
      ? []
      : await prisma.registration.findMany({
          where: {
            userId: { not: userId },
            partnerUserId: null,
            partnerName: { not: null },
            OR: [
              ...couples.map((c) => ({ eventId: c.eventId, bibNumber: c.bib })),
              ...(partnerIds.length > 0
                ? [{ userId: { in: partnerIds } }]
                : []),
            ],
          },
          select: registrationPartnerNameSelect,
          take: MAX_PARTNER_SCRUB_ROWS,
        });
  const legacyIds = legacyPartnerRegistrations
    .filter((r) =>
      personNameMatches(r.partnerName, user.firstName, user.lastName),
    )
    .map((r) => r.id);

  const resultFilters: Prisma.ResultWhereInput[] = [
    ...couples.flatMap((c) => [
      // The import stores the bib as scraped (a string); seeds as a number.
      { eventId: c.eventId, details: { path: ["bib"], equals: String(c.bib) } },
      { eventId: c.eventId, details: { path: ["bib"], equals: c.bib } },
    ]),
    ...asPartner.map((r) => ({ eventId: r.eventId, userId: r.userId })),
    // Imported couple results recognising the user as second member (#652).
    { partnerUserId: userId },
  ];
  const coupleResults = await prisma.result.findMany({
    where: { userId: { not: userId }, OR: resultFilters },
    select: partnerCoupleResultSelect,
    take: MAX_PARTNER_SCRUB_ROWS,
  });

  if (
    [
      own,
      asPartner,
      partnerships,
      legacyPartnerRegistrations,
      coupleResults,
    ].some((rows) => rows.length === MAX_PARTNER_SCRUB_ROWS)
  ) {
    // No user identifier in the log.
    logger.warn(
      `Account deletion: a partner-name read hit the ${MAX_PARTNER_SCRUB_ROWS} cap — some partner rows may keep the name`,
    );
  }

  const ops: Prisma.PrismaPromise<unknown>[] = [];
  const competitionIds = new Set<string>();
  if (legacyIds.length > 0) {
    ops.push(
      prisma.registration.updateMany({
        where: { id: { in: legacyIds }, partnerUserId: null },
        data: { partnerName: null },
      }),
    );
  }
  for (const result of coupleResults) {
    const label = readParticipantLabel(result.details);
    const scrubbed =
      label && scrubParticipantLabel(label, user.firstName, user.lastName);
    if (!scrubbed) continue;
    competitionIds.add(result.event.competitionId);
    ops.push(
      // Guarded on the partner's userId read above: a row re-imported under
      // another account or deleted meanwhile matches nothing (0 rows)
      // instead of being rewritten or failing the whole deletion.
      prisma.result.updateMany({
        where: { id: result.id, userId: result.userId },
        data: {
          details: {
            ...(result.details as Prisma.JsonObject),
            participant: scrubbed,
          },
        },
      }),
    );
  }
  return { ops, competitionIds: [...competitionIds] };
}
