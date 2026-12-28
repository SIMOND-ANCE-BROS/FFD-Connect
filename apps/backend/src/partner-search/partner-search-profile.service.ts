import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
  ServiceUnavailableException,
} from "@nestjs/common";
import { PartnerSearchPhotoStatus } from "@prisma/client";
import { randomUUID } from "crypto";
import { CircuitBreakerService } from "../common/circuit-breaker/circuit-breaker.service";
import { PrismaService } from "../prisma/prisma.service";
import { BlobStorageService } from "../storage/blob-storage.service";
import {
  openStoredDocument,
  type StoredDocumentFile,
} from "../storage/open-stored-document";
import { RenewalDocumentFileCleaner } from "../storage/renewal-document-file-cleaner.service";
import { getErrorMessage } from "../utils/error.utils";
import {
  idOnlySelect,
  partnerSearchOwnProfileSelect,
  partnerSearchPhotoFileSelect,
} from "../utils/prisma-selects";
import { withTimeout } from "../utils/timeout.utils";
import type {
  PartnerSearchMeDto,
  SavePartnerSearchProfileDto,
} from "./dto/partner-search.dto";
import { stripJpegMetadata } from "./jpeg-metadata";
import { PartnerSearchAccessService } from "./partner-search-access.service";
import { PartnerSearchNotificationService } from "./partner-search-notification.service";
import {
  assertAcceptableText,
  assertNoContactDetails,
} from "./partner-search-text";
import { PARTNER_SEARCH_MAX_PHOTOS } from "./partner-search.constants";

const UPLOAD_TIMEOUT_MS = 15_000;

/** Own profile and photos of the partner search (#8). */
@Injectable()
export class PartnerSearchProfileService {
  private readonly logger = new Logger(PartnerSearchProfileService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly access: PartnerSearchAccessService,
    private readonly blobStorage: BlobStorageService,
    private readonly circuitBreaker: CircuitBreakerService,
    private readonly files: RenewalDocumentFileCleaner,
    private readonly notifications: PartnerSearchNotificationService,
  ) {}

  /** Answers a refused account too: it may still delete what it left. */
  async getMine(userId: string): Promise<PartnerSearchMeDto> {
    const [refusal, profile] = await Promise.all([
      this.access.refusalOf(userId),
      this.prisma.partnerSearchProfile.findUnique({
        where: { userId },
        select: partnerSearchOwnProfileSelect,
      }),
    ]);
    return { refusal, profile };
  }

  async save(
    userId: string,
    dto: SavePartnerSearchProfileDto,
  ): Promise<PartnerSearchMeDto> {
    await this.access.assertAllowed(userId);
    assertAcceptableText(dto.about);
    assertNoContactDetails(dto.about);
    const minHeightCm = dto.minHeightCm ?? null;
    const maxHeightCm = dto.maxHeightCm ?? null;
    if (
      minHeightCm !== null &&
      maxHeightCm !== null &&
      minHeightCm > maxHeightCm
    ) {
      throw new BadRequestException(
        "La taille minimale dépasse la taille maximale.",
      );
    }
    const data = {
      visible: dto.visible,
      styles: dto.styles,
      danceRole: dto.danceRole,
      seekingRole: dto.seekingRole,
      goal: dto.goal,
      heightCm: dto.heightCm,
      minHeightCm,
      maxHeightCm,
      region: dto.region,
      about: dto.about ? dto.about : null,
    };
    const profile = await this.prisma.partnerSearchProfile.upsert({
      where: { userId },
      create: { userId, ...data },
      update: data,
      select: partnerSearchOwnProfileSelect,
    });
    return { refusal: null, profile };
  }

  /**
   * Leaves the partner search: profile, photos and choices are erased, the
   * conversations are left. Blocks, reports and a suspension stay.
   */
  async remove(userId: string): Promise<void> {
    const photos = await this.prisma.partnerSearchPhoto.findMany({
      where: { profile: { userId } },
      select: partnerSearchPhotoFileSelect,
      take: 100,
    });
    await this.prisma.$transaction([
      this.prisma.partnerSearchProfile.deleteMany({ where: { userId } }),
      this.prisma.partnerSearchChoice.deleteMany({
        where: { OR: [{ fromUserId: userId }, { toUserId: userId }] },
      }),
      this.prisma.partnerSearchMatch.updateMany({
        where: {
          closedAt: null,
          OR: [{ userAId: userId }, { userBId: userId }],
        },
        data: { closedAt: new Date(), closedById: userId },
      }),
    ]);
    await this.files.deleteFiles(
      photos.flatMap((photo) => photo.filePath ?? []),
      "partner-photo",
    );
  }

  async addPhoto(userId: string, file: Buffer): Promise<PartnerSearchMeDto> {
    await this.access.assertAllowed(userId);
    const picture = stripJpegMetadata(file);
    const profile = await this.prisma.partnerSearchProfile.findUnique({
      where: { userId },
      select: idOnlySelect,
    });
    if (!profile) {
      throw new ConflictException("Enregistrez d'abord votre profil.");
    }
    const filePath = await this.store(picture);
    try {
      await this.prisma.$transaction(async (tx) => {
        // Two uploads at once: the row lock keeps the count true.
        const locked = await tx.$queryRaw<
          { id: string }[]
        >`SELECT "id" FROM "PartnerSearchProfile" WHERE "id" = ${profile.id} FOR UPDATE`;
        if (locked.length === 0) {
          throw new ConflictException("Enregistrez d'abord votre profil.");
        }
        const count = await tx.partnerSearchPhoto.count({
          where: {
            profileId: profile.id,
            status: { not: PartnerSearchPhotoStatus.REJECTED },
          },
        });
        if (count >= PARTNER_SEARCH_MAX_PHOTOS) {
          throw new ConflictException(
            `Votre profil a déjà ${PARTNER_SEARCH_MAX_PHOTOS} photos : retirez-en une d'abord.`,
          );
        }
        await tx.partnerSearchPhoto.create({
          data: { profileId: profile.id, filePath },
          select: idOnlySelect,
        });
      });
    } catch (error) {
      await this.files.deleteFiles([filePath], "upload-rollback");
      throw error;
    }
    void this.notifications.notifyModerators("photoToReview");
    return this.getMine(userId);
  }

  async removePhoto(
    userId: string,
    photoId: string,
  ): Promise<PartnerSearchMeDto> {
    const photo = await this.prisma.partnerSearchPhoto.findFirst({
      where: { id: photoId, profile: { userId } },
      select: partnerSearchPhotoFileSelect,
    });
    if (!photo) throw new NotFoundException("Photo introuvable");
    await this.prisma.partnerSearchPhoto.deleteMany({
      where: { id: photo.id },
    });
    if (photo.filePath) {
      await this.files.deleteFiles([photo.filePath], "partner-photo");
    }
    return this.getMine(userId);
  }

  /**
   * Own photo whatever its status, or an approved photo of somebody this
   * dancer may see. Everything else is « introuvable », never « interdit ».
   */
  async openPhoto(
    userId: string,
    photoId: string,
  ): Promise<StoredDocumentFile> {
    const photo = await this.prisma.partnerSearchPhoto.findUnique({
      where: { id: photoId },
      select: partnerSearchPhotoFileSelect,
    });
    if (!photo?.filePath || !(await this.maySee(userId, photo))) {
      throw new NotFoundException("Photo introuvable");
    }
    return openStoredDocument(
      {
        blobStorage: this.blobStorage,
        circuitBreaker: this.circuitBreaker,
        logger: this.logger,
      },
      photo.filePath,
    );
  }

  private async maySee(
    userId: string,
    photo: {
      status: PartnerSearchPhotoStatus;
      profile: { userId: string };
    },
  ): Promise<boolean> {
    const ownerId = photo.profile.userId;
    if (ownerId === userId) return true;
    if (photo.status !== PartnerSearchPhotoStatus.APPROVED) return false;
    const [mine, theirs, blocked, ownProfile] = await Promise.all([
      this.access.refusalOf(userId),
      this.access.refusalOf(ownerId),
      this.access.isBlocked(userId, ownerId),
      this.prisma.partnerSearchProfile.count({ where: { userId } }),
    ]);
    return !mine && !theirs && !blocked && ownProfile > 0;
  }

  /** Unlike an attestation, a photo without its file means nothing: 503. */
  private async store(picture: Buffer): Promise<string> {
    const unavailable = () =>
      new ServiceUnavailableException(
        "Envoi de photo momentanément indisponible, réessayez dans un instant.",
      );
    if (!this.blobStorage.isEnabled()) throw unavailable();
    const name = `${randomUUID()}.jpg`;
    try {
      await this.circuitBreaker.fire("azure-blob", () =>
        withTimeout(
          this.blobStorage.uploadBuffer(
            picture,
            name,
            this.blobStorage.getUploadsContainer(),
          ),
          UPLOAD_TIMEOUT_MS,
          "blob upload (partner photo)",
        ),
      );
    } catch (error) {
      this.logger.warn(
        `Partner photo upload failed: ${getErrorMessage(error)}`,
      );
      throw unavailable();
    }
    return name;
  }
}
