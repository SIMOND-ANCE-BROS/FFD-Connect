import { HttpModule } from "@nestjs/axios";
import { Module } from "@nestjs/common";
import { RedisModule } from "../redis/redis.module";
import { WdsfApiClient } from "./events/wdsf-api.client";
import { WdsfEventsController } from "./events/wdsf-events.controller";
import { WdsfEventsQueryService } from "./events/wdsf-events.query-service";
import { WdsfSnapshotCache } from "./events/wdsf-snapshot.cache";
import { WdsfController } from "./wdsf.controller";
import { WdsfService } from "./wdsf.service";

@Module({
  imports: [HttpModule, RedisModule],
  controllers: [WdsfController, WdsfEventsController],
  providers: [
    WdsfService,
    WdsfApiClient,
    WdsfSnapshotCache,
    WdsfEventsQueryService,
  ],
  exports: [WdsfService],
})
export class WdsfModule {}
