import {
  CanActivate,
  ExecutionContext,
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { createHash, timingSafeEqual } from "crypto";
import type { Request } from "express";
import { FederationLinkClient } from "./federation-link.client";

const digest = (value: string) => createHash("sha256").update(value).digest();

/**
 * Notices of the linked extranet, `Authorization: Bearer <FFD_LINK_SECRET>`.
 * Without a link the route does not exist (404).
 */
@Injectable()
export class FederationLinkGuard implements CanActivate {
  constructor(
    private readonly config: ConfigService,
    private readonly link: FederationLinkClient,
  ) {}

  canActivate(context: ExecutionContext): boolean {
    if (!this.link.isEnabled()) throw new NotFoundException();
    const secret = this.config.getOrThrow<string>("ffd.linkSecret");
    const given = context.switchToHttp().getRequest<Request>()
      .headers.authorization;
    if (
      typeof given !== "string" ||
      !timingSafeEqual(digest(given), digest(`Bearer ${secret}`))
    ) {
      throw new UnauthorizedException();
    }
    return true;
  }
}
