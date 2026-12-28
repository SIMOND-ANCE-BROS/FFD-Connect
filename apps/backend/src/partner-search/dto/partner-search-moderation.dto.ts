import { ApiProperty, ApiPropertyOptional } from "@nestjs/swagger";
import {
  PartnerSearchReportReason,
  PartnerSearchReportStatus,
} from "@prisma/client";
import { Type } from "class-transformer";
import { IsEnum, IsInt, IsOptional, Max, Min } from "class-validator";
import { AdminPageMetaDto } from "../../admin/dto/admin-audit.dto";

export const PARTNER_MODERATION_PAGE_MAX = 50;
export const PARTNER_MODERATION_PAGE_DEFAULT = 20;

export class PartnerModerationPageQueryDto {
  @ApiPropertyOptional({ minimum: 0, default: 0 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  skip?: number;

  @ApiPropertyOptional({
    minimum: 1,
    maximum: PARTNER_MODERATION_PAGE_MAX,
    default: PARTNER_MODERATION_PAGE_DEFAULT,
  })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(PARTNER_MODERATION_PAGE_MAX)
  take?: number;
}

export class ListPartnerReportsQueryDto extends PartnerModerationPageQueryDto {
  @ApiPropertyOptional({
    enum: PartnerSearchReportStatus,
    enumName: "PartnerSearchReportStatus",
    default: PartnerSearchReportStatus.OPEN,
  })
  @IsOptional()
  @IsEnum(PartnerSearchReportStatus)
  status?: PartnerSearchReportStatus;
}

export class PartnerModerationPersonDto {
  @ApiProperty() id!: string;
  @ApiProperty() firstName!: string;
  @ApiProperty() lastName!: string;
}

export class AdminPartnerPhotoDto {
  @ApiProperty() id!: string;
  @ApiProperty() createdAt!: Date;
  @ApiProperty({ type: PartnerModerationPersonDto })
  user!: PartnerModerationPersonDto;
}

export class AdminPartnerPhotosPageDto {
  @ApiProperty({ type: [AdminPartnerPhotoDto] }) data!: AdminPartnerPhotoDto[];
  @ApiProperty({ type: AdminPageMetaDto }) meta!: AdminPageMetaDto;
}

export class AdminPartnerReportDto {
  @ApiProperty() id!: string;
  @ApiProperty({
    enum: PartnerSearchReportReason,
    enumName: "PartnerSearchReportReason",
  })
  reason!: PartnerSearchReportReason;
  @ApiProperty({
    enum: PartnerSearchReportStatus,
    enumName: "PartnerSearchReportStatus",
  })
  status!: PartnerSearchReportStatus;
  @ApiProperty() createdAt!: Date;
  @ApiProperty({ type: Date, nullable: true }) reviewedAt!: Date | null;
  @ApiProperty({ type: PartnerModerationPersonDto })
  reported!: PartnerModerationPersonDto;
  @ApiProperty({ description: "Accès à la recherche de partenaire suspendu." })
  suspended!: boolean;
}

export class AdminPartnerReportsPageDto {
  @ApiProperty({ type: [AdminPartnerReportDto] })
  data!: AdminPartnerReportDto[];
  @ApiProperty({ type: AdminPageMetaDto }) meta!: AdminPageMetaDto;
}

export class AdminPartnerReportMessageDto {
  @ApiProperty() fromReporter!: boolean;
  @ApiProperty() body!: string;
  @ApiProperty({ format: "date-time" }) createdAt!: string;
}

export class AdminPartnerReportDetailDto extends AdminPartnerReportDto {
  @ApiProperty({ type: String, nullable: true }) comment!: string | null;
  @ApiProperty({ type: PartnerModerationPersonDto, nullable: true })
  reporter!: PartnerModerationPersonDto | null;
  @ApiProperty({
    type: [AdminPartnerReportMessageDto],
    description: "Derniers messages au moment du signalement.",
  })
  messages!: AdminPartnerReportMessageDto[];
  @ApiProperty({
    type: [String],
    description: "Photos actuellement visibles du profil signalé.",
  })
  photoIds!: string[];
  @ApiProperty({ type: String, nullable: true }) about!: string | null;
}
