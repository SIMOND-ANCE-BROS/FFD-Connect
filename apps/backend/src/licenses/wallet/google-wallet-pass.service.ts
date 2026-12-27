import {
  ForbiddenException,
  Injectable,
  Logger,
  ServiceUnavailableException,
} from "@nestjs/common";
import * as Sentry from "@sentry/nestjs";
import { assessLegalAge } from "../../common/birth-date/legal-age.util";
import { PrismaService } from "../../prisma/prisma.service";
import { LicenseQrService } from "../qr/license-qr.service";
import { googleWalletHolderSelect } from "../../utils/prisma-selects";
import {
  buildErasedGoogleWalletObject,
  buildGoogleWalletObject,
} from "./google-wallet-pass";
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
  private readonly logger = new Logger(GoogleWalletPassService.name);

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

  /**
   * Licence whose pass must be emptied once this account is gone, to read
   * BEFORE the deletion (it unlinks the licence). Null when there cannot be a
   * pass: only adults may add one.
   */
  async findLicenseToErase(userId: string): Promise<string | null> {
    if (!this.client.issuerId) return null;
    const license = await this.prisma.license.findUnique({
      where: { userId },
      select: googleWalletHolderSelect,
    });
    const status = assessLegalAge(license?.user?.birthDate).status;
    return license && status === "ADULT" ? license.id : null;
  }

  /**
   * Empties the pass kept by Google (GDPR art. 17). Never throws: the account
   * is already deleted; a failure is reported for a manual retry, naming the
   * licence id only.
   */
  async erasePass(licenseId: string): Promise<void> {
    const { issuerId } = this.client;
    if (!issuerId) return;
    try {
      await this.client.overwriteStoredPass(
        buildErasedGoogleWalletObject(issuerId, licenseId),
      );
    } catch (error) {
      Sentry.captureException(error, { extra: { licenseId } });
      this.logger.error(
        `Google Wallet pass of licence ${licenseId} not emptied after an account deletion`,
      );
    }
  }
}
