import { BadRequestException } from "@nestjs/common";

/**
 * First filter of what dancers write to each other (#8), required by the app
 * stores. Deliberately short: insults and explicit words only, a person decides
 * on the rest through the reports.
 */
const REFUSED_WORDS = [
  "connard",
  "connasse",
  "salope",
  "salaud",
  "encule",
  "enculer",
  "pute",
  "pede",
  "tapette",
  "gouine",
  "negre",
  "negresse",
  "bougnoule",
  "bicot",
  "youpin",
  "chintok",
  "nique ta mere",
  "ntm",
  "fdp",
  "bite",
  "chatte",
  "nichons",
  "baiser avec",
  "sucer",
  "nudes",
  "suicide toi",
];

const REFUSED = new RegExp(
  `(^|[^a-z0-9])(${REFUSED_WORDS.join("|")})s?($|[^a-z0-9])`,
);

const fold = (text: string): string =>
  text
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[\s'’-]+/g, " ");

const CONTACT_DETAILS =
  /[^\s@]+@[^\s@]+\.[a-z]{2,}|(?:\+\d{2}|0)[\s.-]?\d(?:[\s.-]?\d{2}){4}|https?:\/\/|www\./i;

export function assertAcceptableText(text: string | null | undefined): void {
  if (text && REFUSED.test(fold(text))) {
    throw new BadRequestException(
      "Ce texte contient un mot qui n'est pas accepté. Reformulez-le.",
    );
  }
}

/** A profile is read by people the dancer has not chosen. */
export function assertNoContactDetails(text: string | null | undefined): void {
  if (text && CONTACT_DETAILS.test(text)) {
    throw new BadRequestException(
      "N'indiquez pas de téléphone, d'e-mail ni de lien dans votre profil : vous pourrez les donner dans une discussion.",
    );
  }
}
