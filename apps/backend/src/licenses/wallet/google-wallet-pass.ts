import { disciplineLabel } from "../../common/competition-level";
import { parisEndOfDay, toLicenseQrExpiry } from "../qr/license-qr";
import { WalletPassLicense } from "./wallet-license";

/**
 * Content of the Google Wallet license pass (#165): pure, no Nest, no I/O.
 *
 * Same fields and neutral wording as the Apple pass (#160): it is produced by
 * the FFD Connect app and must not look like an official federation card.
 */

const PASS_TITLE = "FFD Connect";
/** App colour (theme `ffdBlue`); Google picks the text colour itself. */
const BACKGROUND_COLOR = "#004481";
/** App icon, no federation logo. Google downloads it from a public address. */
const LOGO_URL = "https://ffd.gabin-simond.fr/app-logo.png";

interface LocalizedString {
  defaultValue: { language: "fr"; value: string };
}

const fr = (value: string): LocalizedString => ({
  defaultValue: { language: "fr", value },
});

export function googleWalletClassId(issuerId: string): string {
  return `${issuerId}.ffd-connect-license`;
}

/** Stable per license: adding it again after a renewal updates the pass. */
export function googleWalletObjectId(
  issuerId: string,
  licenseId: string,
): string {
  return `${issuerId}.ffd-connect-license-${licenseId}`;
}

const cardField = (id: string) => ({
  firstValue: { fields: [{ fieldPath: `object.textModulesData['${id}']` }] },
});

/** Shared by every license pass: only the layout, no personal data. */
export function buildGoogleWalletClass(issuerId: string) {
  return {
    id: googleWalletClassId(issuerId),
    // A license is personal: one Google account, on all its devices.
    multipleDevicesAndHoldersAllowedStatus: "ONE_USER_ALL_DEVICES",
    classTemplateInfo: {
      cardTemplateOverride: {
        cardRowTemplateInfos: [
          {
            twoItems: {
              startItem: cardField("number"),
              endItem: cardField("validUntil"),
            },
          },
          { oneItem: { item: cardField("category") } },
        ],
      },
    },
  };
}

/** `YYYY-MM-DD` → `DD/MM/YYYY` (French display, no time zone involved). */
function frenchDay(day: string): string {
  return day.split("-").reverse().join("/");
}

export function buildGoogleWalletObject(input: {
  issuerId: string;
  license: WalletPassLicense;
  /** Signed QR content (exactly what the app displays and check-in reads). */
  qrMessage: string;
}) {
  const { issuerId, license, qrMessage } = input;
  const expiryDay = toLicenseQrExpiry(license.validUntil);
  const holder =
    `${license.firstName} ${license.lastName}`.trim() || license.number;

  return {
    id: googleWalletObjectId(issuerId, license.id),
    classId: googleWalletClassId(issuerId),
    state: "ACTIVE",
    cardTitle: fr(PASS_TITLE),
    subheader: fr("Titulaire"),
    header: fr(holder),
    logo: {
      sourceUri: { uri: LOGO_URL },
      contentDescription: fr(PASS_TITLE),
    },
    hexBackgroundColor: BACKGROUND_COLOR,
    barcode: {
      type: "QR_CODE",
      value: qrMessage,
      alternateText: license.number,
    },
    validTimeInterval: {
      end: { date: parisEndOfDay(expiryDay).toISOString() },
    },
    textModulesData: [
      { id: "number", header: "N° de licence", body: license.number },
      {
        id: "validUntil",
        header: "Valable jusqu'au",
        body: frenchDay(expiryDay),
      },
      {
        id: "category",
        header: "Discipline",
        body: disciplineLabel(license.category),
      },
      {
        id: "about",
        header: "À propos",
        body: "Pass généré par l'application FFD Connect à partir de votre licence. Présentez le QR code au contrôle d'accès. Après un renouvellement, ajoutez de nouveau le pass depuis l'application : il remplace celui-ci.",
      },
    ],
  };
}

export type GoogleWalletObject = ReturnType<typeof buildGoogleWalletObject>;

/**
 * What replaces the pass of a deleted account: Google keeps every pass for
 * good, so its name, number and QR are overwritten and it leaves the active
 * passes. Adding the licence again restores a normal pass.
 */
export function buildErasedGoogleWalletObject(
  issuerId: string,
  licenseId: string,
) {
  return {
    id: googleWalletObjectId(issuerId, licenseId),
    classId: googleWalletClassId(issuerId),
    state: "INACTIVE",
    cardTitle: fr(PASS_TITLE),
    header: fr("Compte supprimé"),
    hexBackgroundColor: BACKGROUND_COLOR,
  };
}

export type ErasedGoogleWalletObject = ReturnType<
  typeof buildErasedGoogleWalletObject
>;
