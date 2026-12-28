import { randomUUID } from "crypto";
import { Readable } from "stream";
import { TestingModule } from "@nestjs/testing";
import {
  PartnerSearchGoal,
  PartnerSearchPhotoStatus,
  PartnerSearchReportReason,
  PartnerSearchReportStatus,
  PartnerSearchRole,
  PartnerSearchStyle,
  UserRole,
} from "@prisma/client";
import type { SavePartnerSearchProfileDto } from "../src/partner-search/dto/partner-search.dto";
import { PartnerSearchConversationService } from "../src/partner-search/partner-search-conversation.service";
import { PartnerSearchDiscoveryService } from "../src/partner-search/partner-search-discovery.service";
import { PartnerSearchModerationService } from "../src/partner-search/partner-search-moderation.service";
import { PartnerSearchProfileService } from "../src/partner-search/partner-search-profile.service";
import { PartnerSearchRetentionService } from "../src/partner-search/partner-search-retention.service";
import { PartnerSearchSafetyService } from "../src/partner-search/partner-search-safety.service";
import { PrismaService } from "../src/prisma/prisma.service";
import { BlobStorageService } from "../src/storage/blob-storage.service";
import { AccountDeletionService } from "../src/users/account-deletion.service";
import { UsersService } from "../src/users/users.service";
import { buildServiceModule } from "./integration-app.builder";

/**
 * Partner search (#8) on a real database: who sees whom, crossed choices at
 * once, what is left after a block, a report or a deletion. Fictitious people
 * only.
 */
const DAY_MS = 24 * 60 * 60 * 1000;
const { LEADER, FOLLOWER, BOTH } = PartnerSearchRole;

/** Smallest thing the server takes for a JPEG. */
const JPEG = Buffer.from([
  0xff, 0xd8, 0xff, 0xda, 0x00, 0x03, 0x01, 0x12, 0x34, 0xff, 0xd9,
]);

describe("Partner search (integration, real DB)", () => {
  let moduleRef: TestingModule;
  let prisma: PrismaService;
  let profiles: PartnerSearchProfileService;
  let discovery: PartnerSearchDiscoveryService;
  let conversations: PartnerSearchConversationService;
  let safety: PartnerSearchSafetyService;
  let moderation: PartnerSearchModerationService;
  let retention: PartnerSearchRetentionService;
  const userIds: string[] = [];
  const region = "Corse";
  const files = new Map<string, Buffer>();

  beforeAll(async () => {
    const built = await buildServiceModule({
      extra: (builder) =>
        builder.overrideProvider(BlobStorageService).useValue({
          isEnabled: () => true,
          getUploadsContainer: () => "uploads",
          uploadBuffer: async (content: Buffer, name: string) => {
            files.set(name, content);
          },
          downloadStream: async (name: string) =>
            Readable.from([files.get(name) ?? Buffer.alloc(0)]),
          deleteFile: async (name: string) => {
            files.delete(name);
          },
        }),
    });
    moduleRef = built.module;
    prisma = built.prisma;
    profiles = moduleRef.get(PartnerSearchProfileService);
    discovery = moduleRef.get(PartnerSearchDiscoveryService);
    conversations = moduleRef.get(PartnerSearchConversationService);
    safety = moduleRef.get(PartnerSearchSafetyService);
    moderation = moduleRef.get(PartnerSearchModerationService);
    retention = moduleRef.get(PartnerSearchRetentionService);
  });

  afterEach(async () => {
    await prisma.adminAuditLog.deleteMany({
      where: { actorId: { in: userIds } },
    });
    await prisma.license.deleteMany({ where: { userId: { in: userIds } } });
    await prisma.user.deleteMany({ where: { id: { in: userIds } } });
    userIds.length = 0;
    files.clear();
  });

  afterAll(async () => {
    await moduleRef.close();
  });

  const account = async (
    firstName: string,
    birthDate: Date | null = new Date("1990-01-01T00:00:00Z"),
  ): Promise<string> => {
    const user = await prisma.user.create({
      data: {
        email: `${randomUUID()}@test.local`,
        password: "x",
        firstName,
        lastName: "Exemple",
        role: UserRole.LICENSEE,
        birthDate,
        license: {
          create: {
            number: `T-${randomUUID().slice(0, 8)}`,
            validUntil: new Date("2099-12-31T00:00:00Z"),
            category: "Latin",
            clubName: "Test",
          },
        },
      },
    });
    userIds.push(user.id);
    return user.id;
  };

  const profile = (
    over: Partial<SavePartnerSearchProfileDto> = {},
  ): SavePartnerSearchProfileDto => ({
    visible: true,
    styles: [PartnerSearchStyle.LATIN],
    danceRole: LEADER,
    seekingRole: FOLLOWER,
    goal: PartnerSearchGoal.COMPETITION,
    heightCm: 180,
    region,
    ...over,
  });

  const dancer = async (
    firstName: string,
    over: Partial<SavePartnerSearchProfileDto> = {},
  ): Promise<{ id: string; profileId: string }> => {
    const id = await account(firstName);
    const saved = await profiles.save(id, profile(over));
    return { id, profileId: saved.profile?.id ?? "" };
  };

  const seenBy = async (userId: string): Promise<string[]> =>
    (await discovery.candidates(userId, { region })).map(
      (card) => card.displayName,
    );

  /** Two dancers who chose each other. */
  const pair = async () => {
    const leo = await dancer("Léo");
    const ana = await dancer("Ana", {
      danceRole: FOLLOWER,
      seekingRole: LEADER,
      heightCm: 168,
    });
    await discovery.choose(leo.id, { profileId: ana.profileId, liked: true });
    const { matchId } = await discovery.choose(ana.id, {
      profileId: leo.profileId,
      liked: true,
    });
    if (!matchId) throw new Error("no match");
    return { leo, ana, matchId };
  };

  describe("access", () => {
    it("refuses a minor, an unknown age and a dancer without a profile", async () => {
      const minor = await account(
        "Mineur",
        new Date(Date.now() - 16 * 365 * DAY_MS),
      );
      const unknown = await account("Inconnu", null);
      const without = await account("Sans");

      await expect(profiles.save(minor, profile())).rejects.toThrow("adultes");
      await expect(profiles.save(unknown, profile())).rejects.toThrow("âge");
      expect(await profiles.getMine(minor)).toEqual({
        refusal: "MINOR",
        profile: null,
      });
      await expect(discovery.candidates(without, {})).rejects.toThrow(
        "Enregistrez",
      );
    });

    it("never shows a profile whose account turns out to be a minor's", async () => {
      const leo = await dancer("Léo");
      const ana = await dancer("Ana", {
        danceRole: FOLLOWER,
        seekingRole: LEADER,
      });
      expect(await seenBy(leo.id)).toEqual(["Ana E."]);

      // Corrected afterwards: the licence number carries the real date.
      await prisma.license.update({
        where: { userId: ana.id },
        data: { number: "20120315-exe-an01" },
      });

      expect(await seenBy(leo.id)).toEqual([]);
      await expect(
        discovery.choose(leo.id, { profileId: ana.profileId, liked: true }),
      ).rejects.toThrow("plus disponible");
    });
  });

  describe("deck", () => {
    it("matches roles and heights both ways, and leaves hidden profiles out", async () => {
      const leo = await dancer("Léo", { minHeightCm: 160, maxHeightCm: 172 });
      const follower = { danceRole: FOLLOWER, seekingRole: LEADER };
      await dancer("Ana", { ...follower, heightCm: 168 });
      await dancer("Zoé", { ...follower, heightCm: 178 });
      await dancer("Eve", { ...follower, heightCm: 165, maxHeightCm: 175 });
      await dancer("Max", { danceRole: LEADER, heightCm: 168 });
      await dancer("Sam", {
        danceRole: BOTH,
        seekingRole: BOTH,
        heightCm: 170,
      });
      await dancer("Lou", { ...follower, heightCm: 168, visible: false });
      await dancer("Mia", {
        ...follower,
        heightCm: 168,
        styles: [PartnerSearchStyle.STANDARD],
      });

      expect((await seenBy(leo.id)).sort()).toEqual(["Ana E.", "Sam E."]);
    });

    it("hides a passed profile for 30 days, a chosen one for good", async () => {
      const leo = await dancer("Léo");
      const ana = await dancer("Ana", {
        danceRole: FOLLOWER,
        seekingRole: LEADER,
      });
      await discovery.choose(leo.id, {
        profileId: ana.profileId,
        liked: false,
      });
      expect(await seenBy(leo.id)).toEqual([]);

      const old = { createdAt: new Date(Date.now() - 31 * DAY_MS) };
      await prisma.partnerSearchChoice.updateMany({
        where: { fromUserId: leo.id },
        data: old,
      });
      expect(await seenBy(leo.id)).toEqual(["Ana E."]);

      await discovery.choose(leo.id, { profileId: ana.profileId, liked: true });
      await prisma.partnerSearchChoice.updateMany({
        where: { fromUserId: leo.id },
        data: old,
      });
      expect(await seenBy(leo.id)).toEqual([]);
    });

    it("never gives the account id nor the full name", async () => {
      const leo = await dancer("Léo");
      const ana = await dancer("Ana", {
        danceRole: FOLLOWER,
        seekingRole: LEADER,
      });
      const cards = JSON.stringify(await discovery.candidates(leo.id, {}));
      expect(cards).toContain(ana.profileId);
      expect(cards).not.toContain(ana.id);
      expect(cards).not.toContain("Exemple");
    });
  });

  describe("choices", () => {
    it("opens one conversation when both choose at the same moment", async () => {
      const leo = await dancer("Léo");
      const ana = await dancer("Ana");
      const [a, b] = await Promise.all([
        discovery.choose(leo.id, { profileId: ana.profileId, liked: true }),
        discovery.choose(ana.id, { profileId: leo.profileId, liked: true }),
      ]);
      expect([a.matchId, b.matchId].filter(Boolean)).toHaveLength(1);
      expect(await conversations.list(leo.id)).toHaveLength(1);
      expect(await conversations.list(ana.id)).toHaveLength(1);
    });

    it("tells nothing of a choice that is not mutual", async () => {
      const leo = await dancer("Léo");
      const ana = await dancer("Ana");
      expect(
        await discovery.choose(leo.id, {
          profileId: ana.profileId,
          liked: true,
        }),
      ).toEqual({ matchId: null });
      expect(await conversations.list(ana.id)).toEqual([]);
    });
  });

  describe("conversation", () => {
    it("carries messages between the two and nobody else", async () => {
      const { leo, ana, matchId } = await pair();
      const other = await dancer("Eve");
      await conversations.send(leo.id, matchId, "Bonjour Ana");
      await conversations.send(ana.id, matchId, "Bonjour Léo");

      const [conversation] = await conversations.list(leo.id);
      expect(conversation).toMatchObject({
        displayName: "Ana E.",
        closed: false,
        unread: true,
        lastMessage: { mine: false, body: "Bonjour Léo" },
      });
      await conversations.markRead(leo.id, matchId);
      const { items, hasMore } = await conversations.messages(leo.id, matchId);
      expect(items.map((m) => [m.mine, m.body, m.read])).toEqual([
        [false, "Bonjour Léo", true],
        [true, "Bonjour Ana", false],
      ]);
      expect(hasMore).toBe(false);
      await expect(conversations.messages(other.id, matchId)).rejects.toThrow(
        "introuvable",
      );
      await expect(
        conversations.send(other.id, matchId, "Coucou"),
      ).rejects.toThrow("introuvable");
    });

    it("goes back through older messages", async () => {
      const { leo, matchId } = await pair();
      await prisma.partnerSearchMessage.createMany({
        data: Array.from({ length: 60 }, (_, i) => ({
          matchId,
          senderId: leo.id,
          body: `m${i}`,
          createdAt: new Date(Date.now() - (60 - i) * 1000),
        })),
      });
      const first = await conversations.messages(leo.id, matchId);
      expect([first.items.length, first.hasMore]).toEqual([50, true]);
      const second = await conversations.messages(
        leo.id,
        matchId,
        first.items[49].id,
      );
      expect(second.items.map((m) => m.body).at(-1)).toBe("m0");
      expect([second.items.length, second.hasMore]).toEqual([10, false]);
    });

    it("refuses an insult", async () => {
      const { leo, matchId } = await pair();
      await expect(
        conversations.send(leo.id, matchId, "espèce de connard"),
      ).rejects.toThrow("pas accepté");
    });

    it("left by one: gone for them, read-only for the other, new after a new mutual choice", async () => {
      const { leo, ana, matchId } = await pair();
      await conversations.send(leo.id, matchId, "Bonjour");
      await conversations.leave(leo.id, matchId);

      expect(await conversations.list(leo.id)).toEqual([]);
      expect(await conversations.list(ana.id)).toMatchObject([
        { closed: true, profile: null },
      ]);
      await expect(
        conversations.send(ana.id, matchId, "Et alors ?"),
      ).rejects.toThrow("terminée");

      const again = await discovery.choose(leo.id, {
        profileId: ana.profileId,
        liked: true,
      });
      expect(again.matchId).not.toBe(matchId);
      expect(await conversations.list(ana.id)).toMatchObject([
        { closed: false, lastMessage: null },
      ]);
    });
  });

  describe("photos", () => {
    const addPhoto = async (userId: string) => {
      const { profile: saved } = await profiles.addPhoto(userId, JPEG);
      const photo = saved?.photos.at(-1);
      if (!photo) throw new Error("no photo");
      return photo;
    };

    it("stays invisible to the others until a moderator accepts it", async () => {
      const { leo, ana } = await pair();
      const admin = await account("Admin");
      const photo = await addPhoto(ana.id);
      expect(photo.status).toBe(PartnerSearchPhotoStatus.PENDING);
      await expect(profiles.openPhoto(ana.id, photo.id)).resolves.toBeDefined();
      await expect(profiles.openPhoto(leo.id, photo.id)).rejects.toThrow(
        "introuvable",
      );
      const queue = await moderation.listPhotos({ take: 50 });
      expect(queue.data.map((item) => item.id)).toContain(photo.id);

      await moderation.approvePhoto(admin, photo.id);
      await expect(profiles.openPhoto(leo.id, photo.id)).resolves.toBeDefined();
      const [conversation] = await conversations.list(leo.id);
      expect(conversation.profile?.photoIds).toEqual([photo.id]);
      await expect(moderation.approvePhoto(admin, photo.id)).rejects.toThrow(
        "déjà",
      );
    });

    it("erases the file of a refused photo", async () => {
      const ana = await dancer("Ana");
      const admin = await account("Admin");
      const photo = await addPhoto(ana.id);
      expect(files.size).toBe(1);
      await moderation.rejectPhoto(admin, photo.id);
      expect(files.size).toBe(0);
      await expect(profiles.openPhoto(ana.id, photo.id)).rejects.toThrow();
    });

    it("keeps at most three photos, even sent together", async () => {
      const ana = await dancer("Ana");
      const results = await Promise.allSettled(
        Array.from({ length: 5 }, () => profiles.addPhoto(ana.id, JPEG)),
      );
      expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(3);
      expect(files.size).toBe(3);
    });
  });

  describe("safety", () => {
    it("a block hides each from the other, conversation and photos included", async () => {
      const { leo, ana, matchId } = await pair();
      const admin = await account("Admin");
      const { profile: saved } = await profiles.addPhoto(leo.id, JPEG);
      const photoId = saved?.photos[0].id ?? "";
      await moderation.approvePhoto(admin, photoId);

      await safety.block(ana.id, { matchId });

      expect(await seenBy(ana.id)).toEqual([]);
      expect(await seenBy(leo.id)).toEqual([]);
      expect(await conversations.list(ana.id)).toEqual([]);
      await expect(profiles.openPhoto(ana.id, photoId)).rejects.toThrow();
      await expect(
        discovery.choose(leo.id, { profileId: ana.profileId, liked: true }),
      ).rejects.toThrow("plus disponible");

      const [blocked] = await safety.listBlocks(ana.id);
      expect(blocked.displayName).toBe("Léo E.");
      await expect(safety.unblock(leo.id, blocked.id)).rejects.toThrow();
      await safety.unblock(ana.id, blocked.id);
      expect(await safety.listBlocks(ana.id)).toEqual([]);
    });

    it("a report keeps the messages even if the reported dancer leaves everything", async () => {
      const { leo, ana, matchId } = await pair();
      const admin = await account("Admin");
      await conversations.send(leo.id, matchId, "Message déplacé");
      await profiles.remove(leo.id);
      await safety.report(ana.id, {
        matchId,
        reason: PartnerSearchReportReason.HARASSMENT,
        comment: "Il insiste",
      });
      await expect(
        safety.report(ana.id, {
          matchId,
          reason: PartnerSearchReportReason.OTHER,
        }),
      ).rejects.toThrow("déjà en cours");

      const page = await moderation.listReports({ take: 50 });
      const report = page.data.find((item) => item.reported.id === leo.id);
      const detail = await moderation.report(admin, report?.id ?? "");
      expect(detail).toMatchObject({
        comment: "Il insiste",
        reporter: { id: ana.id },
        messages: [{ fromReporter: false, body: "Message déplacé" }],
      });

      await moderation.suspend(admin, detail.id);
      // A new profile lifts nothing.
      await expect(profiles.save(leo.id, profile())).rejects.toThrow(
        "suspendu",
      );
      await moderation.liftSuspension(admin, detail.id);
      await expect(profiles.save(leo.id, profile())).resolves.toMatchObject({
        refusal: null,
      });
      const trail = await prisma.adminAuditLog.findMany({
        where: { actorId: admin },
        orderBy: { createdAt: "asc" },
      });
      expect(trail.map((row) => row.action)).toEqual([
        "PARTNER_REPORT_VIEW",
        "PARTNER_REPORT_SUSPEND",
        "PARTNER_SUSPENSION_LIFT",
      ]);
      expect(JSON.stringify(trail)).not.toContain("déplacé");
    });

    it("a suspension closes the conversations at once", async () => {
      const { leo, ana, matchId } = await pair();
      await prisma.partnerSearchSuspension.create({ data: { userId: leo.id } });
      expect(await conversations.list(ana.id)).toMatchObject([
        { closed: true, profile: null },
      ]);
      await expect(
        conversations.send(ana.id, matchId, "Bonjour"),
      ).rejects.toThrow("terminée");
      await expect(conversations.list(leo.id)).rejects.toThrow("suspendu");
    });
  });

  describe("erasure", () => {
    it("purges old conversations, passes, decided reports and refused photos only", async () => {
      const { leo, ana, matchId } = await pair();
      const recent = await dancer("Eve");
      await discovery.choose(leo.id, {
        profileId: recent.profileId,
        liked: false,
      });
      const ago = (days: number) => new Date(Date.now() - days * DAY_MS);
      await prisma.partnerSearchMatch.update({
        where: { id: matchId },
        data: { lastActivityAt: ago(364) },
      });
      const report = (status: PartnerSearchReportStatus, days: number) =>
        prisma.partnerSearchReport.create({
          data: {
            reporterId: ana.id,
            reportedId: leo.id,
            reason: PartnerSearchReportReason.OTHER,
            status,
            createdAt: ago(days),
            reviewedAt:
              status === PartnerSearchReportStatus.OPEN ? null : ago(days),
          },
        });
      const open = await report(PartnerSearchReportStatus.OPEN, 500);
      await report(PartnerSearchReportStatus.DISMISSED, 366);

      await retention.purge();
      expect(await conversations.list(leo.id)).toHaveLength(1);
      expect(
        await prisma.partnerSearchChoice.count({
          where: { fromUserId: leo.id, liked: false },
        }),
      ).toBe(1);
      expect(
        await prisma.partnerSearchReport.findMany({
          where: { reportedId: leo.id },
          select: { id: true },
        }),
      ).toEqual([{ id: open.id }]);

      await retention.purge(new Date(Date.now() + 31 * DAY_MS));
      expect(await conversations.list(leo.id)).toEqual([]);
      expect(
        await prisma.partnerSearchChoice.count({
          where: { fromUserId: leo.id, liked: false },
        }),
      ).toBe(0);
    });

    it("exports own words only, and leaves nothing after the account", async () => {
      const { leo, ana, matchId } = await pair();
      await profiles.addPhoto(leo.id, JPEG);
      await conversations.send(leo.id, matchId, "Mon message");
      await conversations.send(ana.id, matchId, "Sa réponse");

      const exported = JSON.stringify(
        await moduleRef.get(UsersService).exportMyData(leo.id),
      );
      expect(exported).toContain("Mon message");
      expect(exported).not.toContain("Sa réponse");
      expect(exported).not.toContain(ana.id);

      await moduleRef.get(AccountDeletionService).deleteAccount(leo.id);
      expect(files.size).toBe(0);
      expect(await conversations.list(ana.id)).toEqual([]);
      expect(
        await prisma.partnerSearchMessage.count({ where: { matchId } }),
      ).toBe(0);
    });
  });
});
