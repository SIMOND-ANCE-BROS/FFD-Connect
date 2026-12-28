import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
  Query,
  Req,
  Res,
  StreamableFile,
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
  ApiProduces,
  ApiResponse,
  ApiTags,
} from "@nestjs/swagger";
import { Throttle } from "@nestjs/throttler";
import { UserRole } from "@prisma/client";
import type { Response } from "express";
import { Roles } from "../auth/decorators/roles.decorator";
import { RolesGuard } from "../auth/guards/roles.guard";
import type { RequestWithUser } from "../auth/interfaces/jwt-payload.interface";
import { JwtAuthGuard } from "../auth/jwt-auth.guard";
import { NoImpersonationGuard } from "../auth/no-impersonation.guard";
import {
  simulatedPartnerSearch,
  simulatedPartnerChoice,
} from "../auth/store-review/store-review-responses";
import {
  StoreReviewRead,
  StoreReviewSimulation,
} from "../auth/store-review/store-review.decorator";
import { ApiCommonErrorResponses } from "../common/decorators/api-error-responses.decorator";
import { ThrottlerUserGuard } from "../common/guards/throttler-user.guard";
import { createFileFilter, validateFile } from "../utils/file-validation.util";
import { createMemoryUploadStorage } from "../utils/upload-storage.util";
import {
  ChoosePartnerDto,
  ListPartnerCandidatesQueryDto,
  PartnerChoiceResultDto,
  PartnerSearchBlockDto,
  PartnerSearchCardDto,
  PartnerSearchMatchDto,
  PartnerSearchMeDto,
  PartnerSearchMessageDto,
  PartnerSearchMessagesDto,
  PartnerSearchMessagesQueryDto,
  PartnerSearchTargetDto,
  ReportPartnerDto,
  SavePartnerSearchProfileDto,
  SendPartnerMessageDto,
} from "./dto/partner-search.dto";
import { PartnerSearchConversationService } from "./partner-search-conversation.service";
import { PartnerSearchDiscoveryService } from "./partner-search-discovery.service";
import { PartnerSearchProfileService } from "./partner-search-profile.service";
import { PartnerSearchSafetyService } from "./partner-search-safety.service";

/** JPEG only: the one format whose metadata the server removes. */
const PHOTO_FILE = {
  allowedMimeTypes: ["image/jpeg", "image/jpg"],
  allowedExtensions: [".jpg", ".jpeg"],
  maxSize: 5 * 1024 * 1024,
};

/** Stays on the device a few minutes, never in a shared cache. */
export const PARTNER_PHOTO_HEADERS: Readonly<Record<string, string>> = {
  "Cache-Control": "private, max-age=600",
  "X-Content-Type-Options": "nosniff",
  "Content-Security-Policy": "sandbox",
};

/**
 * Partner search (#8): adults with a valid licence, voluntary, a conversation
 * only after a mutual choice. Guards and role on the CLASS; the age, the
 * licence and a suspension are read again by each service call. Never open to
 * an impersonated session: these are private conversations.
 */
@ApiTags("partner-search")
@ApiCommonErrorResponses()
@ApiBearerAuth("JWT-auth")
@UseGuards(JwtAuthGuard, RolesGuard, NoImpersonationGuard, ThrottlerUserGuard)
@Throttle({ default: { ttl: 60_000, limit: 120 } })
@Roles(UserRole.LICENSEE)
@Controller("partner-search")
export class PartnerSearchController {
  constructor(
    private readonly profiles: PartnerSearchProfileService,
    private readonly discovery: PartnerSearchDiscoveryService,
    private readonly conversations: PartnerSearchConversationService,
    private readonly safety: PartnerSearchSafetyService,
  ) {}

  @StoreReviewRead(simulatedPartnerSearch)
  @Get("me")
  @ApiOperation({ summary: "Mon accès et mon profil de recherche" })
  @ApiResponse({ status: 200, type: PartnerSearchMeDto })
  getMine(@Req() req: RequestWithUser): Promise<PartnerSearchMeDto> {
    return this.profiles.getMine(req.user.userId);
  }

  @StoreReviewSimulation(simulatedPartnerSearch)
  @Put("me")
  @ApiOperation({ summary: "Enregistrer mon profil de recherche" })
  @ApiResponse({ status: 200, type: PartnerSearchMeDto })
  save(
    @Req() req: RequestWithUser,
    @Body() dto: SavePartnerSearchProfileDto,
  ): Promise<PartnerSearchMeDto> {
    return this.profiles.save(req.user.userId, dto);
  }

  @Delete("me")
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({
    summary: "Quitter la recherche de partenaire",
    description:
      "Efface le profil, les photos et les choix, et ferme les discussions.",
  })
  @ApiResponse({ status: 204 })
  remove(@Req() req: RequestWithUser): Promise<void> {
    return this.profiles.remove(req.user.userId);
  }

  @StoreReviewSimulation(simulatedPartnerSearch)
  @Post("me/photos")
  @Throttle({ default: { ttl: 60_000, limit: 10 } })
  @ApiOperation({
    summary: "Ajouter une photo",
    description:
      "JPEG, 5 Mo au plus. Position et autres informations cachées du fichier sont retirées. Visible après l'accord d'un modérateur.",
  })
  @ApiConsumes("multipart/form-data")
  @ApiBody({
    schema: {
      type: "object",
      required: ["photo"],
      properties: { photo: { type: "string", format: "binary" } },
    },
  })
  @ApiResponse({ status: 201, type: PartnerSearchMeDto })
  @UseInterceptors(
    FileInterceptor("photo", {
      storage: createMemoryUploadStorage(),
      fileFilter: createFileFilter(PHOTO_FILE),
      limits: { fileSize: PHOTO_FILE.maxSize },
    }),
  )
  addPhoto(
    @Req() req: RequestWithUser,
    @UploadedFile() file: Express.Multer.File | undefined,
  ): Promise<PartnerSearchMeDto> {
    if (!file?.buffer) throw new BadRequestException("Photo requise");
    validateFile(file, PHOTO_FILE);
    return this.profiles.addPhoto(req.user.userId, file.buffer);
  }

  @StoreReviewSimulation(simulatedPartnerSearch)
  @Delete("me/photos/:id")
  @ApiOperation({ summary: "Retirer une de mes photos" })
  @ApiResponse({ status: 200, type: PartnerSearchMeDto })
  removePhoto(
    @Req() req: RequestWithUser,
    @Param("id", ParseUUIDPipe) id: string,
  ): Promise<PartnerSearchMeDto> {
    return this.profiles.removePhoto(req.user.userId, id);
  }

  @Get("photos/:id")
  @ApiOperation({
    summary: "Photo d'un profil",
    description:
      "Flux authentifié : la sienne, ou celle, acceptée, d'un profil que l'on peut voir.",
  })
  @ApiProduces("image/jpeg")
  @ApiResponse({
    status: 200,
    content: {
      "image/jpeg": { schema: { type: "string", format: "binary" } },
    },
  })
  async photo(
    @Req() req: RequestWithUser,
    @Param("id", ParseUUIDPipe) id: string,
    @Res({ passthrough: true }) res: Response,
  ): Promise<StreamableFile> {
    const file = await this.profiles.openPhoto(req.user.userId, id);
    for (const [name, value] of Object.entries(PARTNER_PHOTO_HEADERS)) {
      res.setHeader(name, value);
    }
    return new StreamableFile(file.stream, {
      type: file.contentType,
      disposition: "inline",
    });
  }

  @Get("candidates")
  @ApiOperation({
    summary: "Profils à découvrir",
    description:
      "Au plus 20 profils compatibles (danses, rôles et tailles, dans les deux sens), sans ceux déjà choisis ou passés récemment.",
  })
  @ApiResponse({ status: 200, type: [PartnerSearchCardDto] })
  candidates(
    @Req() req: RequestWithUser,
    @Query() query: ListPartnerCandidatesQueryDto,
  ): Promise<PartnerSearchCardDto[]> {
    return this.discovery.candidates(req.user.userId, query);
  }

  @StoreReviewSimulation(simulatedPartnerChoice)
  @Post("choices")
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: "Danser ensemble, ou passer" })
  @ApiResponse({ status: 200, type: PartnerChoiceResultDto })
  choose(
    @Req() req: RequestWithUser,
    @Body() dto: ChoosePartnerDto,
  ): Promise<PartnerChoiceResultDto> {
    return this.discovery.choose(req.user.userId, dto);
  }

  @Get("matches")
  @ApiOperation({ summary: "Mes discussions" })
  @ApiResponse({ status: 200, type: [PartnerSearchMatchDto] })
  matches(@Req() req: RequestWithUser): Promise<PartnerSearchMatchDto[]> {
    return this.conversations.list(req.user.userId);
  }

  @Get("matches/:id/messages")
  @ApiOperation({ summary: "Messages d'une discussion" })
  @ApiResponse({ status: 200, type: PartnerSearchMessagesDto })
  messages(
    @Req() req: RequestWithUser,
    @Param("id", ParseUUIDPipe) id: string,
    @Query() query: PartnerSearchMessagesQueryDto,
  ): Promise<PartnerSearchMessagesDto> {
    return this.conversations.messages(req.user.userId, id, query.before);
  }

  @Post("matches/:id/messages")
  @Throttle({ default: { ttl: 60_000, limit: 30 } })
  @ApiOperation({ summary: "Écrire dans une discussion" })
  @ApiResponse({ status: 201, type: PartnerSearchMessageDto })
  send(
    @Req() req: RequestWithUser,
    @Param("id", ParseUUIDPipe) id: string,
    @Body() dto: SendPartnerMessageDto,
  ): Promise<PartnerSearchMessageDto> {
    return this.conversations.send(req.user.userId, id, dto.body);
  }

  @Post("matches/:id/read")
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: "Marquer une discussion comme lue" })
  @ApiResponse({ status: 204 })
  markRead(
    @Req() req: RequestWithUser,
    @Param("id", ParseUUIDPipe) id: string,
  ): Promise<void> {
    return this.conversations.markRead(req.user.userId, id);
  }

  @Delete("matches/:id")
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: "Quitter une discussion" })
  @ApiResponse({ status: 204 })
  leave(
    @Req() req: RequestWithUser,
    @Param("id", ParseUUIDPipe) id: string,
  ): Promise<void> {
    return this.conversations.leave(req.user.userId, id);
  }

  @Get("blocks")
  @ApiOperation({ summary: "Personnes que j'ai bloquées" })
  @ApiResponse({ status: 200, type: [PartnerSearchBlockDto] })
  blocks(@Req() req: RequestWithUser): Promise<PartnerSearchBlockDto[]> {
    return this.safety.listBlocks(req.user.userId);
  }

  @Post("blocks")
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({
    summary: "Bloquer une personne",
    description:
      "Aucun des deux ne voit plus l'autre. La personne n'est pas prévenue.",
  })
  @ApiResponse({ status: 204 })
  block(
    @Req() req: RequestWithUser,
    @Body() dto: PartnerSearchTargetDto,
  ): Promise<void> {
    return this.safety.block(req.user.userId, dto);
  }

  @Delete("blocks/:id")
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: "Débloquer une personne" })
  @ApiResponse({ status: 204 })
  unblock(
    @Req() req: RequestWithUser,
    @Param("id", ParseUUIDPipe) id: string,
  ): Promise<void> {
    return this.safety.unblock(req.user.userId, id);
  }

  @Post("reports")
  @HttpCode(HttpStatus.NO_CONTENT)
  @Throttle({ default: { ttl: 60_000, limit: 10 } })
  @ApiOperation({
    summary: "Signaler une personne",
    description:
      "Joint les 30 derniers messages échangés. La personne n'est pas prévenue.",
  })
  @ApiResponse({ status: 204 })
  report(
    @Req() req: RequestWithUser,
    @Body() dto: ReportPartnerDto,
  ): Promise<void> {
    return this.safety.report(req.user.userId, dto);
  }
}
