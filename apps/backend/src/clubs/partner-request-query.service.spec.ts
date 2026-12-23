import { Test } from "@nestjs/testing";
import { PartnerRequestStatus, PrismaClient } from "@prisma/client";
import { DeepMockProxy, mockDeep } from "jest-mock-extended";
import { PrismaService } from "../prisma/prisma.service";
import { ClubsService } from "./clubs.service";
import {
  PARTNER_REQUEST_LIST_LIMIT,
  PartnerRequestQueryService,
} from "./partner-request-query.service";

const NOW = new Date("2026-12-17T10:00:00Z");
const bob = { firstName: "Bob", lastName: "Dupont" };

const sentRow = (
  status: PartnerRequestStatus,
  partner: typeof bob | null = bob,
) => ({
  id: `req-${status}`,
  partnerLicenseNumber: "FFD-2",
  status,
  createdAt: NOW,
  partner,
});

describe("PartnerRequestQueryService", () => {
  let service: PartnerRequestQueryService;
  let prisma: DeepMockProxy<PrismaClient>;
  const clubsService = { getClubIdForOrganizer: jest.fn() };

  beforeEach(async () => {
    prisma = mockDeep<PrismaClient>();
    const module = await Test.createTestingModule({
      providers: [
        PartnerRequestQueryService,
        { provide: PrismaService, useValue: prisma },
        { provide: ClubsService, useValue: clubsService },
      ],
    }).compile();
    service = module.get(PartnerRequestQueryService);
    jest.clearAllMocks();
    clubsService.getClubIdForOrganizer.mockResolvedValue("club-1");
  });

  describe("getMine", () => {
    it("hides the partner's name until they accept, shows it after", async () => {
      prisma.partnerRequest.findMany
        .mockResolvedValueOnce([
          sentRow(PartnerRequestStatus.PENDING_PARTNER),
          // Unknown number: no partner account at all — same shape.
          sentRow(PartnerRequestStatus.PENDING_PARTNER, null),
          sentRow(PartnerRequestStatus.DECLINED_BY_PARTNER),
          sentRow(PartnerRequestStatus.CANCELLED),
          sentRow(PartnerRequestStatus.PENDING_CLUB),
          sentRow(PartnerRequestStatus.ACCEPTED),
          sentRow(PartnerRequestStatus.REJECTED_BY_CLUB),
        ] as never)
        .mockResolvedValueOnce([] as never);

      const { sent } = await service.getMine("alice");

      expect(sent.map((r) => [r.status, r.partner])).toEqual([
        [PartnerRequestStatus.PENDING_PARTNER, null],
        [PartnerRequestStatus.PENDING_PARTNER, null],
        [PartnerRequestStatus.DECLINED_BY_PARTNER, null],
        [PartnerRequestStatus.CANCELLED, null],
        [PartnerRequestStatus.PENDING_CLUB, bob],
        [PartnerRequestStatus.ACCEPTED, bob],
        [PartnerRequestStatus.REJECTED_BY_CLUB, bob],
      ]);
      // A known and an unknown number look exactly the same while pending.
      expect(sent[0]).toEqual({ ...sent[1], id: sent[0].id });
    });

    it("lists the received requests waiting for my answer, bounded", async () => {
      prisma.partnerRequest.findMany
        .mockResolvedValueOnce([] as never)
        .mockResolvedValueOnce([
          {
            id: "req-1",
            status: PartnerRequestStatus.PENDING_PARTNER,
            createdAt: NOW,
            requester: {
              firstName: "Alice",
              lastName: "Martin",
              birthDate: new Date("1990-01-01T00:00:00Z"),
            },
            partner: { birthDate: new Date("1991-01-01T00:00:00Z") },
            club: { name: "Club A" },
          },
        ] as never);

      const { received } = await service.getMine("bob");

      expect(received).toEqual([
        {
          id: "req-1",
          status: PartnerRequestStatus.PENDING_PARTNER,
          createdAt: NOW,
          requester: { firstName: "Alice", lastName: "Martin" },
          requesterClubName: "Club A",
        },
      ]);
      const [sentArgs, receivedArgs] =
        prisma.partnerRequest.findMany.mock.calls;
      expect(sentArgs[0]).toEqual(
        expect.objectContaining({
          where: { requesterId: "bob" },
          take: PARTNER_REQUEST_LIST_LIMIT,
        }),
      );
      expect(receivedArgs[0]).toEqual(
        expect.objectContaining({
          where: {
            partnerId: "bob",
            status: PartnerRequestStatus.PENDING_PARTNER,
          },
          take: PARTNER_REQUEST_LIST_LIMIT,
        }),
      );
    });
  });

  describe("getMine, requests to a minor", () => {
    const birth = (age: number) =>
      new Date(Date.UTC(new Date().getUTCFullYear() - age, 0, 1));
    it.each([
      ["hides a request whose requester has come of age", 18, 0],
      ["keeps a request between two minors", 16, 1],
    ])("%s", async (_label, requesterAge, listed) => {
      prisma.partnerRequest.findMany
        .mockResolvedValueOnce([] as never)
        .mockResolvedValueOnce([
          {
            id: "req-1",
            status: PartnerRequestStatus.PENDING_PARTNER,
            createdAt: NOW,
            requester: {
              firstName: "Alice",
              lastName: "Martin",
              birthDate: birth(requesterAge),
            },
            partner: { birthDate: birth(15) },
            club: { name: "Club A" },
          },
        ] as never);

      const { received } = await service.getMine("bob");

      expect(received).toHaveLength(listed);
    });
  });

  describe("getForClub", () => {
    const dancer = (id: string, clubId: string | null, clubName: string) => ({
      id,
      firstName: id,
      lastName: "X",
      clubId,
      clubName: null,
      club: clubId ? { id: clubId, name: clubName } : null,
      category: "Latin",
      ageGroup: null,
      birthDate: new Date("1990-01-01"),
      competitionLevel: null,
      competitionLevelLatin: "Avancé",
      competitionLevelStandard: null,
    });

    it("lists only the club's requests accepted by the partner, with the suggestion", async () => {
      prisma.partnerRequest.findMany.mockResolvedValue([
        {
          id: "req-1",
          createdAt: NOW,
          partnerRespondedAt: NOW,
          requester: dancer("alice", "club-1", "Club A"),
          partner: dancer("bob", "club-2", "Club B"),
        },
      ] as never);

      const [request] = await service.getForClub("org");

      expect(prisma.partnerRequest.findMany.mock.calls[0][0]).toEqual(
        expect.objectContaining({
          where: {
            clubId: "club-1",
            status: PartnerRequestStatus.PENDING_CLUB,
            // A club the requester has left no longer sees it.
            requester: { clubId: "club-1" },
          },
          take: PARTNER_REQUEST_LIST_LIMIT,
        }),
      );
      expect(request.requester).toEqual({
        id: "alice",
        firstName: "alice",
        lastName: "X",
        clubName: "Club A",
      });
      expect(request.partner.clubName).toBe("Club B");
      expect(request.interClub).toBe(true);
      expect(request.coupleAgeGroup).not.toBeUndefined();
      expect(request.suggestedLevelLatin).toBe("Avancé");
      expect(request.suggestedCategories).toEqual(
        expect.arrayContaining([expect.any(String)]),
      );
      // Never the dancers' profile fields beyond the name and club.
      expect(request.requester).not.toHaveProperty("birthDate");
    });

    it("crossed requests of the same two dancers are listed once, the first accepted (#1134)", async () => {
      const alice = dancer("alice", "club-1", "Club A");
      const bob = dancer("bob", "club-1", "Club A");
      const row = (
        id: string,
        requester: typeof alice,
        partner: typeof bob,
      ) => ({
        id,
        createdAt: NOW,
        partnerRespondedAt: NOW,
        requester,
        partner,
      });
      prisma.partnerRequest.findMany.mockResolvedValue([
        row("req-1", alice, bob),
        row("req-2", bob, alice),
        row("req-3", alice, dancer("carl", "club-1", "Club A")),
      ] as never);

      const requests = await service.getForClub("org");

      expect(requests.map((r) => r.id)).toEqual(["req-1", "req-3"]);
    });

    it("same club: not inter-club", async () => {
      prisma.partnerRequest.findMany.mockResolvedValue([
        {
          id: "req-1",
          createdAt: NOW,
          partnerRespondedAt: NOW,
          requester: dancer("alice", "club-1", "Club A"),
          partner: dancer("bob", "club-1", "Club A"),
        },
      ] as never);

      const [request] = await service.getForClub("org");
      expect(request.interClub).toBe(false);
    });
  });
});
