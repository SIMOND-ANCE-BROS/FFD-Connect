import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Post,
  Req,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from "@nestjs/common";
import { FileInterceptor } from "@nestjs/platform-express";
import {
  ApiBearerAuth,
  ApiBody,
  ApiConsumes,
  ApiOperation,
  ApiResponse,
  ApiTags,
} from "@nestjs/swagger";
import { Throttle } from "@nestjs/throttler";
import { UserRole } from "@prisma/client";
import { Roles } from "../auth/decorators/roles.decorator";
import { RolesGuard } from "../auth/guards/roles.guard";
import type { RequestWithUser } from "../auth/interfaces/jwt-payload.interface";
import { JwtAuthGuard } from "../auth/jwt-auth.guard";
import { NoImpersonationGuard } from "../auth/no-impersonation.guard";
import { simulatedLicenseClaim } from "../auth/store-review/store-review-responses";
import {
  StoreReviewOwnData,
  StoreReviewSimulation,
} from "../auth/store-review/store-review.decorator";
import { ApiCommonErrorResponses } from "../common/decorators/api-error-responses.decorator";
import { ThrottlerUserGuard } from "../common/guards/throttler-user.guard";
import {
  createFileFilter,
  FILE_TYPES,
  validateFile,
} from "../utils/file-validation.util";
import {
  createMemoryUploadStorage,
  generateBlobName,
} from "../utils/upload-storage.util";
import {
  LicenseClaimDto,
  SubmitLicenseClaimDto,
} from "./dto/license-claim.dto";
import { LicenseClaimService } from "./license-claim.service";

/** « Cette licence est à moi » (#987): proof of holding, licensee side. */
@ApiTags("licenses")
@ApiCommonErrorResponses()
@ApiBearerAuth("JWT-auth")
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(UserRole.LICENSEE)
@Controller("licenses/claim")
export class LicenseClaimController {
  constructor(private readonly claims: LicenseClaimService) {}

  @StoreReviewOwnData()
  @Get()
  @ApiOperation({
    summary: "Ma demande de rattachement de licence",
    description:
      "Dit si une licence est rattachée au compte et, sinon, où en est la preuve demandée.",
  })
  @ApiResponse({ status: 200, type: LicenseClaimDto })
  getMine(@Req() req: RequestWithUser): Promise<LicenseClaimDto> {
    return this.claims.getMine(req.user.userId);
  }

  @StoreReviewSimulation(simulatedLicenseClaim)
  @Post()
  // Each upload runs a paid OCR call, and tells whether a number exists.
  @UseGuards(NoImpersonationGuard, ThrottlerUserGuard)
  @Throttle({ default: { ttl: 60_000, limit: 5 } })
  @ApiOperation({
    summary: "Prouver qu'une licence est la mienne",
    description:
      "Envoie l'attestation de licence. Si elle porte le numéro et le nom du compte, et qu'aucun compte n'a jamais détenu la licence, celle-ci est rattachée tout de suite et le fichier n'est pas conservé. Sinon la demande attend la décision d'un administrateur.",
  })
  @ApiConsumes("multipart/form-data")
  @ApiBody({
    schema: {
      type: "object",
      required: ["licenseNumber", "document"],
      properties: {
        licenseNumber: { type: "string", example: "FFD-2025-12345" },
        document: { type: "string", format: "binary" },
      },
    },
  })
  @ApiResponse({ status: 201, type: LicenseClaimDto })
  @ApiResponse({ status: 400, description: "Fichier ou licence invalide" })
  @ApiResponse({ status: 404, description: "Numéro de licence introuvable" })
  @UseInterceptors(
    FileInterceptor("document", {
      storage: createMemoryUploadStorage(),
      fileFilter: createFileFilter(FILE_TYPES.CERTIFICATES),
      limits: { fileSize: FILE_TYPES.CERTIFICATES.maxSize },
    }),
  )
  submit(
    @Req() req: RequestWithUser,
    @Body() body: SubmitLicenseClaimDto,
    @UploadedFile() file: Express.Multer.File | undefined,
  ): Promise<LicenseClaimDto> {
    if (!file?.buffer) throw new BadRequestException("Attestation requise");
    validateFile(file, FILE_TYPES.CERTIFICATES);
    return this.claims.submitProof(
      req.user.userId,
      body.licenseNumber,
      file.buffer,
      generateBlobName(file),
    );
  }
}
