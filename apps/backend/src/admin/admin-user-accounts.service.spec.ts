import { PRODUCTION_BCRYPT_ROUNDS } from "../../test/mocks/bcrypt.mock";
import { emailLookupFor } from "../../test/mocks/email-lookup.mock";
import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from "@nestjs/common";
import { Test } from "@nestjs/testing";
import { Prisma, UserRole } from "@prisma/client";
import * as bcrypt from "bcrypt";
import {
  createMockPrismaService,
  MockPrismaService,
} from "../../test/mocks/prisma.mock";
import { AuthPasswordService } from "../auth/auth-password.service";
import { EmailService } from "../auth/email.service";
import { PrismaService } from "../prisma/prisma.service";
import { AdminAuditService } from "./admin-audit.service";
import {
  AdminUserAccountsService,
  INVITATION_EXPIRY_HOURS,
} from "./admin-user-accounts.service";
import type { CreateAdminUserDto } from "./dto/admin-user-accounts.dto";
import { syncUserDisciplines } from "../disciplines/user-disciplines.sync";

// Dual write of the disciplines (#1023): rows covered on a real database
// (test/user-discipline-dual-write.integration-spec.ts); here only the call.
jest.mock("../disciplines/user-disciplines.sync", () => ({
  ...jest.requireActual<object>("../disciplines/user-disciplines.sync"),
  syncUserDisciplines: jest.fn().mockResolvedValue(undefined),
}));

// Real hashes at the minimum cost: cost 12 ran these tests past their budget
// under load (#546). The requested cost is asserted below.
jest.mock("bcrypt", () =>
  jest
    .requireActual<
      typeof import("../../test/mocks/bcrypt.mock")
    >("../../test/mocks/bcrypt.mock")
    .cheapBcrypt(),
);

describe("AdminUserAccountsService", () => {
  let service: AdminUserAccountsService;
  let prisma: MockPrismaService;
  let audit: { record: jest.Mock };
  let passwords: { issuePasswordToken: jest.Mock };
  let email: { sendInvitationEmail: jest.Mock };

  beforeEach(async () => {
    jest.mocked(syncUserDisciplines).mockClear();
    prisma = createMockPrismaService();
    prisma.$transaction.mockImplementation(((fn: (tx: unknown) => unknown) =>
      fn(prisma)) as never);
    prisma.user.findUnique.mockResolvedValue(null);
    // E-mail lookup (#465): the address is free by default.
    prisma.$queryRaw.mockResolvedValue([] as never);
    prisma.club.findUnique.mockResolvedValue(null);
    prisma.club.findFirst.mockResolvedValue(null);
    prisma.club.findMany.mockResolvedValue([{ id: "c-new" }] as never);
    prisma.club.create.mockResolvedValue({
      id: "c-new",
      name: "Club Neuf",
    } as never);
    prisma.user.create.mockResolvedValue({ id: "u-new" } as never);
    prisma.adminAuditLog.findFirst.mockResolvedValue({ id: "a1" } as never);
    audit = { record: jest.fn() };
    passwords = { issuePasswordToken: jest.fn().mockResolvedValue("plain") };
    email = { sendInvitationEmail: jest.fn().mockResolvedValue(undefined) };
    const moduleRef = await Test.createTestingModule({
      providers: [
        AdminUserAccountsService,
        { provide: PrismaService, useValue: prisma },
        { provide: AdminAuditService, useValue: audit },
        { provide: AuthPasswordService, useValue: passwords },
        { provide: EmailService, useValue: email },
      ],
    }).compile();
    service = moduleRef.get(AdminUserAccountsService);
  });

  const base = {
    email: " Jeanne@Example.FR ",
    firstName: "Jeanne",
    lastName: "Martin",
  };
  const dto = (o: Partial<CreateAdminUserDto>): CreateAdminUserDto => ({
    ...base,
    role: UserRole.LICENSEE,
    ...o,
  });

  it("creates a CLUB account with a new club, audits USER_CREATE, then invites", async () => {
    const res = await service.create(
      "admin-1",
      dto({ role: UserRole.CLUB, clubName: " Club Neuf " }),
    );

    expect(prisma.club.create).toHaveBeenCalledWith({
      data: { name: "Club Neuf" },
      select: { id: true, name: true },
    });
    const userData = prisma.user.create.mock.calls[0][0].data;
    expect(userData).toMatchObject({
      email: "jeanne@example.fr",
      emailNormalized: "jeanne@example.fr", // lookup key (#526)
      firstName: "Jeanne",
      lastName: "Martin",
      role: UserRole.CLUB,
      clubId: "c-new",
      clubName: "Club Neuf",
    });
    expect(userData.password).toMatch(/^\$2[aby]\$/);
    expect(bcrypt.hash).toHaveBeenCalledWith(
      expect.stringMatching(/^[0-9a-f]{64}$/),
      PRODUCTION_BCRYPT_ROUNDS,
    );
    expect(audit.record).toHaveBeenCalledWith(prisma, {
      actorId: "admin-1",
      action: "USER_CREATE",
      targetType: "USER",
      targetId: "u-new",
      after: {
        email: "jeanne@example.fr",
        role: "CLUB",
        clubId: "c-new",
        clubName: "Club Neuf",
      },
    });
    expect(passwords.issuePasswordToken).toHaveBeenCalledWith(
      "u-new",
      INVITATION_EXPIRY_HOURS,
    );
    expect(email.sendInvitationEmail).toHaveBeenCalledWith(
      "jeanne@example.fr",
      "plain",
      "Jeanne",
      UserRole.CLUB,
    );
    expect(res).toEqual({
      userId: "u-new",
      clubId: "c-new",
      invitationSent: true,
    });
  });

  it("creates a licensee without club, with the profile fields it was given", async () => {
    const res = await service.create(
      "admin-1",
      dto({ category: "Latin", nationalRanking: 12, ageGroup: null }),
    );

    const userData = prisma.user.create.mock.calls[0][0].data;
    expect(userData).toMatchObject({
      role: UserRole.LICENSEE,
      clubId: null,
      clubName: null,
      category: "Latin",
      nationalRanking: 12,
    });
    expect(userData.ageGroup).toBeUndefined();
    expect(audit.record.mock.calls[0][1].after).toEqual({
      email: "jeanne@example.fr",
      role: "LICENSEE",
      category: "Latin",
      nationalRanking: 12,
    });
    expect(email.sendInvitationEmail).toHaveBeenCalledWith(
      "jeanne@example.fr",
      "plain",
      "Jeanne",
      UserRole.LICENSEE,
    );
    expect(res.clubId).toBeNull();
    // Dual write (#1023), in the transaction, after the user is created.
    expect(syncUserDisciplines).toHaveBeenCalledWith(prisma, "u-new");
    expect(
      jest.mocked(syncUserDisciplines).mock.invocationCallOrder[0],
    ).toBeGreaterThan(prisma.user.create.mock.invocationCallOrder[0]);
  });

  it("creates a licensee with a competition level per discipline", async () => {
    await service.create(
      "admin-1",
      dto({
        competitionLevelLatin: "International",
        competitionLevelStandard: "Débutant",
      }),
    );

    expect(prisma.user.create.mock.calls[0][0].data).toMatchObject({
      competitionLevelLatin: "International",
      competitionLevelStandard: "Débutant",
      // Rollback mirror of the deprecated single level (#239).
      competitionLevel: "International",
    });
  });

  it("writes no legacy level when no level is given, and never audits it", async () => {
    await service.create("admin-1", dto({}));

    // No discipline field: nothing to mirror (#1023).
    expect(syncUserDisciplines).not.toHaveBeenCalled();

    expect(prisma.user.create.mock.calls[0][0].data.competitionLevel).toBe(
      undefined,
    );
    expect(audit.record.mock.calls[0][1].after).not.toHaveProperty(
      "competitionLevel",
    );
  });

  it("mirrors a legacy single level to both disciplines on creation", async () => {
    await service.create("admin-1", dto({ competitionLevel: "Avancé" }));

    expect(prisma.user.create.mock.calls[0][0].data).toMatchObject({
      competitionLevel: "Avancé",
      competitionLevelLatin: "Avancé",
      competitionLevelStandard: "Avancé",
    });
  });

  describe("extraRoles at creation", () => {
    it("stores the list normalised against the main role and audits it", async () => {
      await service.create(
        "admin-1",
        dto({
          role: UserRole.STAFF,
          extraRoles: [UserRole.STAFF, UserRole.LICENSEE],
        }),
      );
      expect(prisma.user.create.mock.calls[0][0].data).toMatchObject({
        role: UserRole.STAFF,
        extraRoles: [UserRole.LICENSEE],
      });
      expect(audit.record.mock.calls[0][1].after).toMatchObject({
        extraRoles: [UserRole.LICENSEE],
      });
    });

    it("leaves extraRoles out of the audit row when the list ends up empty", async () => {
      await service.create(
        "admin-1",
        dto({ role: UserRole.STAFF, extraRoles: [UserRole.STAFF] }),
      );
      expect(prisma.user.create.mock.calls[0][0].data.extraRoles).toEqual([]);
      expect(audit.record.mock.calls[0][1].after).not.toHaveProperty(
        "extraRoles",
      );
    });

    it("refuses ADMIN as an extra role, writing nothing", async () => {
      await expect(
        service.create("admin-1", dto({ extraRoles: [UserRole.ADMIN] })),
      ).rejects.toThrow(
        new BadRequestException(
          "Le rôle Admin ne peut pas être attribué à la création",
        ),
      );
      expect(prisma.user.create).not.toHaveBeenCalled();
    });

    it("refuses an extra CLUB role without a club, writing nothing", async () => {
      await expect(
        service.create("admin-1", dto({ extraRoles: [UserRole.CLUB] })),
      ).rejects.toThrow(
        new BadRequestException(
          "Un rôle Club supplémentaire nécessite un club",
        ),
      );
      expect(prisma.user.create).not.toHaveBeenCalled();
    });

    it("accepts an extra CLUB role with a clubId", async () => {
      prisma.club.findUnique.mockResolvedValue({
        id: "c1",
        name: "Club A",
        disabledAt: null,
      } as never);
      await service.create(
        "admin-1",
        dto({ extraRoles: [UserRole.CLUB], clubId: "c1" }),
      );
      expect(prisma.user.create.mock.calls[0][0].data.extraRoles).toEqual([
        UserRole.CLUB,
      ]);
    });

    it("accepts an extra CLUB role with a clubName (the club is created)", async () => {
      await service.create(
        "admin-1",
        dto({
          role: UserRole.STAFF,
          extraRoles: [UserRole.CLUB],
          clubName: "Club Neuf",
        }),
      );
      expect(prisma.user.create.mock.calls[0][0].data.extraRoles).toEqual([
        UserRole.CLUB,
      ]);
    });
  });

  it("attaches a STAFF account to an existing club by id", async () => {
    prisma.club.findUnique.mockResolvedValue({
      id: "c1",
      name: "Club A",
      disabledAt: null,
    } as never);
    await service.create(
      "admin-1",
      dto({ role: UserRole.STAFF, clubId: "c1" }),
    );
    expect(prisma.club.create).not.toHaveBeenCalled();
    expect(prisma.user.create.mock.calls[0][0].data).toMatchObject({
      role: UserRole.STAFF,
      clubId: "c1",
      clubName: "Club A",
    });
  });

  it.each([
    ["a new club for a non-Club role", { clubName: "Club Neuf" }],
    ["a Club account without club", { role: UserRole.CLUB }],
    [
      "both clubId and clubName",
      { role: UserRole.CLUB, clubId: "c1", clubName: "A" },
    ],
  ] as const)("400s on %s, writing nothing", async (_label, o) => {
    await expect(service.create("admin-1", dto(o))).rejects.toBeInstanceOf(
      BadRequestException,
    );
    expect(prisma.user.create).not.toHaveBeenCalled();
  });

  it("400s on a disabled club id, writing nothing", async () => {
    prisma.club.findUnique.mockResolvedValue({
      id: "c1",
      name: "Club A",
      disabledAt: new Date(),
    } as never);
    await expect(
      service.create("admin-1", dto({ role: UserRole.CLUB, clubId: "c1" })),
    ).rejects.toThrow(new BadRequestException("Ce club est désactivé."));
    expect(prisma.user.create).not.toHaveBeenCalled();
    expect(email.sendInvitationEmail).not.toHaveBeenCalled();
  });

  it("400s on role ADMIN even if validation was bypassed, writing nothing", async () => {
    await expect(
      service.create("admin-1", {
        ...dto({}),
        role: UserRole.ADMIN as never,
      }),
    ).rejects.toThrow(
      new BadRequestException(
        "Un compte administrateur ne peut pas être créé ici",
      ),
    );
    expect(prisma.user.create).not.toHaveBeenCalled();
  });

  it("400s with the role-based message when a non-Club account names a new club", async () => {
    await expect(
      service.create("admin-1", dto({ clubName: "Club Neuf" })),
    ).rejects.toThrow(
      new BadRequestException(
        "Seul un compte ayant le rôle Club peut créer un nouveau club",
      ),
    );
  });

  it("400s on an unknown club id", async () => {
    await expect(
      service.create("admin-1", dto({ clubId: "c9" })),
    ).rejects.toThrow(new BadRequestException("Club introuvable"));
  });

  it("409s on an email already used, looked up in normalised form", async () => {
    prisma.$queryRaw.mockResolvedValue([
      { id: "x", email: "jeanne@example.fr" },
    ] as never);
    await expect(service.create("admin-1", dto({}))).rejects.toBeInstanceOf(
      ConflictException,
    );
    expect(prisma.$queryRaw).toHaveBeenCalledWith(
      emailLookupFor("jeanne@example.fr"),
    );
  });

  it("409s on a legacy account whose stored email differs only by case (#465)", async () => {
    prisma.$queryRaw.mockResolvedValue([
      { id: "legacy", email: "Jeanne@Example.fr" },
    ] as never);
    await expect(service.create("admin-1", dto({}))).rejects.toBeInstanceOf(
      ConflictException,
    );
    expect(prisma.$queryRaw).toHaveBeenCalledWith(
      emailLookupFor("jeanne@example.fr"),
    );
    expect(prisma.user.create).not.toHaveBeenCalled();
  });

  it("409s with the existing club id when the new club name exists", async () => {
    prisma.club.findFirst.mockResolvedValue({
      id: "c1",
      name: "Club A",
    } as never);
    await expect(
      service.create(
        "admin-1",
        dto({ role: UserRole.CLUB, clubName: "Club A" }),
      ),
    ).rejects.toMatchObject({ response: { existingClubId: "c1" } });
  });

  it("409s when the new club name differs from an existing one only by case", async () => {
    prisma.club.findFirst.mockResolvedValue({
      id: "c1",
      name: "Club A",
    } as never);
    await expect(
      service.create(
        "admin-1",
        dto({ role: UserRole.CLUB, clubName: "club a" }),
      ),
    ).rejects.toMatchObject({ response: { existingClubId: "c1" } });
    expect(prisma.club.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { name: { equals: "club a", mode: "insensitive" } },
      }),
    );
    expect(prisma.club.create).not.toHaveBeenCalled();
  });

  it("keeps the account and reports invitationSent=false when the email fails", async () => {
    email.sendInvitationEmail.mockRejectedValue(new Error("down"));
    const res = await service.create("admin-1", dto({}));
    expect(res.invitationSent).toBe(false);
    expect(prisma.user.create).toHaveBeenCalled();
  });

  describe("concurrent duplicates (P2002)", () => {
    const p2002 = (target: string[]) =>
      new Prisma.PrismaClientKnownRequestError("dup", {
        code: "P2002",
        clientVersion: "x",
        meta: { target },
      });

    it("maps an email race to a 409", async () => {
      prisma.user.create.mockRejectedValue(p2002(["email"]));
      await expect(service.create("admin-1", dto({}))).rejects.toMatchObject({
        status: 409,
        response: expect.objectContaining({
          message: "Cet email est déjà utilisé",
        }),
      });
    });

    it("maps a club-name race to a 409 carrying existingClubId", async () => {
      prisma.club.create.mockRejectedValue(p2002(["name"]));
      prisma.club.findFirst
        .mockResolvedValueOnce(null)
        .mockResolvedValueOnce({ id: "c9", name: "Club Neuf" } as never);
      await expect(
        service.create(
          "admin-1",
          dto({ role: UserRole.CLUB, clubName: "Club Neuf" }),
        ),
      ).rejects.toMatchObject({
        status: 409,
        response: {
          message: "Un club porte déjà ce nom",
          existingClubId: "c9",
        },
      });
    });

    it("rethrows anything that is not a P2002", async () => {
      const boom = new Error("db down");
      prisma.user.create.mockRejectedValue(boom);
      await expect(service.create("admin-1", dto({}))).rejects.toBe(boom);
    });
  });

  describe("resendInvitation", () => {
    const target = {
      id: "u1",
      email: "j@x.fr",
      firstName: "J",
      role: UserRole.LICENSEE,
      lastLoginAt: null,
      disabledAt: null,
      club: null,
    };

    it("re-issues a token for any non-admin role, with that role's wording, and audits", async () => {
      prisma.user.findUnique.mockResolvedValue(target as never);
      const res = await service.resendInvitation("admin-1", "u1");
      expect(passwords.issuePasswordToken).toHaveBeenCalledWith(
        "u1",
        INVITATION_EXPIRY_HOURS,
      );
      expect(email.sendInvitationEmail).toHaveBeenCalledWith(
        "j@x.fr",
        "plain",
        "J",
        UserRole.LICENSEE,
      );
      expect(audit.record).toHaveBeenCalledWith(
        prisma,
        expect.objectContaining({
          action: "INVITATION_RESEND",
          targetId: "u1",
        }),
      );
      expect(res).toEqual({ invitationSent: true });
    });

    it.each([
      [
        "an ADMIN account",
        { role: UserRole.ADMIN },
        "Un compte administrateur ne reçoit pas d'invitation",
      ],
      [
        "a LICENSEE account with an extra ADMIN role",
        { role: UserRole.LICENSEE, extraRoles: [UserRole.ADMIN] },
        "Un compte administrateur ne reçoit pas d'invitation",
      ],
      [
        "an account that has logged in",
        { lastLoginAt: new Date() },
        "Ce compte s'est déjà connecté",
      ],
      [
        "a disabled account",
        { disabledAt: new Date() },
        "Ce compte est désactivé",
      ],
      [
        "a CLUB account whose club is disabled",
        { role: UserRole.CLUB, club: { disabledAt: new Date() } },
        "Ce club est désactivé.",
      ],
    ])("400s for %s, without auditing or mailing", async (_l, o, message) => {
      prisma.user.findUnique.mockResolvedValue({ ...target, ...o } as never);
      await expect(service.resendInvitation("admin-1", "u1")).rejects.toThrow(
        new BadRequestException(message),
      );
      expect(audit.record).not.toHaveBeenCalled();
      expect(passwords.issuePasswordToken).not.toHaveBeenCalled();
    });

    it("400s for an account not created from the back-office", async () => {
      prisma.user.findUnique.mockResolvedValue(target as never);
      prisma.adminAuditLog.findFirst.mockResolvedValue(null);
      await expect(service.resendInvitation("admin-1", "u1")).rejects.toThrow(
        new BadRequestException(
          "Ce compte n'a pas été créé depuis le back-office.",
        ),
      );
      expect(prisma.adminAuditLog.findFirst).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({ targetId: "u1" }) as unknown,
        }),
      );
      expect(audit.record).not.toHaveBeenCalled();
      expect(passwords.issuePasswordToken).not.toHaveBeenCalled();
    });

    it("re-invites a CLUB account whose club is active", async () => {
      prisma.user.findUnique.mockResolvedValue({
        ...target,
        role: UserRole.CLUB,
        club: { disabledAt: null },
      } as never);
      await expect(service.resendInvitation("admin-1", "u1")).resolves.toEqual({
        invitationSent: true,
      });
    });

    it("404s on an unknown user", async () => {
      await expect(
        service.resendInvitation("admin-1", "nope"),
      ).rejects.toBeInstanceOf(NotFoundException);
    });
  });
});
