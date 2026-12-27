import {
  ForbiddenException,
  Injectable,
  ServiceUnavailableException,
} from "@nestjs/common";
import { assessLegalAge } from "../../common/birth-date/legal-age.util";
import { PrismaService } from "../../prisma/prisma.service";
import { LicenseQrService } from "../qr/license-qr.service";
import { buildGoogleWalletObject } from "./google-wallet-pass";
import {
  GOOGLE_WALLET_UNAVAILABLE_MESSAGE,
  GoogleWalletClient,
} from "./google-wallet.client";
import { loadWalletPassLicense } from "./wallet-license";

export const GOOGLE_LICENSE_EXPIRED_MESSAGE =
  "Licence expirée : renouvelez-la avant de l'ajouter à Google Wallet";
export const GOOGLE_WALLET_ADULTS_ONLY_MESSAGE =
  "L'ajout à Google Wallet est réservé aux licenciés majeurs";

/** Google Wallet pass of the caller's own license (#165). */
@Injectable()
export class GoogleWalletPassService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly licenseQrService: LicenseQrService,
    private readonly client: GoogleWalletClient,
  ) {}

  /**
   * Whether the app may offer the pass to this holder. Unlike Apple's, this
   * pass is stored on Google's servers: a minor's data is never sent there,
   * and an unknown birth date counts as a minor.
   */
  isAvailableFor(birthDate: Date | null, now: Date = new Date()): boolean {
    return (
      this.client.issuerId !== null &&
      this.licenseQrService.canSign() &&
      assessLegalAge(birthDate, now).status === "ADULT"
    );
  }

  async createSaveUrl(userId: string, now: Date = new Date()): Promise<string> {
    const { issuerId } = this.client;
    if (!issuerId) {
      throw new ServiceUnavailableException(GOOGLE_WALLET_UNAVAILABLE_MESSAGE);
    }
    const { license, birthDate } = await loadWalletPassLicense(
      this.prisma,
      userId,
      now,
      GOOGLE_LICENSE_EXPIRED_MESSAGE,
    );
    if (assessLegalAge(birthDate, now).status !== "ADULT") {
      throw new ForbiddenException(GOOGLE_WALLET_ADULTS_ONLY_MESSAGE);
    }
    // A static pass must never carry an unsigned QR.
    const qrMessage = this.licenseQrService.buildQrCode(license);
    if (!qrMessage) {
      throw new ServiceUnavailableException(GOOGLE_WALLET_UNAVAILABLE_MESSAGE);
    }
    return this.client.createSaveUrl(
      buildGoogleWalletObject({ issuerId, license, qrMessage }),
    );
  }
}
