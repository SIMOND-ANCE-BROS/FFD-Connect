import { randomUUID } from "crypto";
import { INestApplication } from "@nestjs/common";
import { JwtService } from "@nestjs/jwt";
import { LicenseClaimStatus, UserRole } from "@prisma/client";
import { Readable } from "stream";
import request from "supertest";
import { LicenseClaimRetentionService } from "../src/licenses/license-claim-retention.service";
import { PrismaService } from "../src/prisma/prisma.service";
import { BlobStorageService } from "../src/storage/blob-storage.service";
import { OcrService } from "../src/utils/ocr.service";
import { buildHttpApp } from "./integration-app.builder";

const API = "/api/v1";
/** Smallest thing the upload filter takes for a JPEG. */
const PHOTO = Buffer.concat([
  Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]),
  Buffer.from("JFIF\0"),
  Buffer.alloc(64),
]);

/**
 * Proof that a licence belongs to an account (#987, ADR-0027), on a real
 * database: automatic link, staff review, licence already taken, retention.
 */
describe("Licence claim (integration, real DB, #987)", () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let jwt: JwtService;
  const tag = randomUUID().slice(0, 8);
  const blobs = new Set<string>();
  const ocr = { matchLicenseProof: jest.fn() };
  const match = (numberMatches: boolean, nameMatches: boolean) =>
    ocr.matchLicenseProof.mockResolvedValue({ numberMatches, nameMatches });

  beforeAll(async () => {
    jest
      .spyOn(LicenseClaimRetentionService.prototype, "onModuleInit")
      .mockImplementation(() => undefined);
    ({ app, prisma, jwt } = await buildHttpApp({
      throttle: true,
      extra: (builder) =>
        builder
          .overrideProvider(OcrService)
          .useValue(ocr)
          .overrideProvider(BlobStorageService)
          .useValue({
            isEnabled: () => true,
            getUploadsContainer: () => "uploads",
            uploadBuffer: jest.fn(async (_: Buffer, name: string) => {
              blobs.add(name);
            }),
            deleteFile: jest.fn(async (name: string) => {
              blobs.delete(name);
            }),
            downloadStream: jest.fn(async () => Readable.from([PHOTO])),
          }),
    }));
  });

  beforeEach(() => {
    blobs.clear();
    match(true, true);
  });

  afterAll(async () => {
    await prisma.license.deleteMany({ where: { number: { contains: tag } } });
    await prisma.user.deleteMany({ where: { email: { contains: tag } } });
    await app.close();
  });

  const createUser = async (role: UserRole = UserRole.LICENSEE) => {
    const user = await prisma.user.create({
      data: {
        email: `${randomUUID()}@${tag}.test`,
        password: "x",
        firstName: "Léa",
        lastName: "Martin",
        role,
      },
      select: { id: true, email: true, role: true },
    });
    const token = jwt.sign({
      sub: user.id,
      email: user.email,
      role: user.role,
    });
    return { id: user.id, token };
  };
  const createLicence = async (
    prefix: string,
    data: { userId?: string; releasedAt?: Date; validUntil?: Date } = {},
  ) => {
    const number = `${prefix}-${tag}-${randomUUID().slice(0, 4)}`;
    await prisma.license.create({
      data: {
        number,
        validUntil: new Date("2099-08-31T00:00:00Z"),
        category: "Latin",
        clubName: "Club Preuve",
        ...data,
      },
      select: { id: true },
    });
    return number;
  };
  const holderOf = async (number: string) =>
    (await prisma.license.findUniqueOrThrow({ where: { number } })).userId;
  const server = () => app.getHttpServer() as Parameters<typeof request>[0];
  const submit = (token: string, number: string) =>
    request(server())
      .post(`${API}/licenses/claim`)
      .set("Authorization", `Bearer ${token}`)
      .field("licenseNumber", number)
      .attach("document", PHOTO, {
        filename: "attestation.jpg",
        contentType: "image/jpeg",
      });
  const admin = (token: string, path = "") => ({
    get: () =>
      request(server())
        .get(`${API}/admin/license-claims${path}`)
        .set("Authorization", `Bearer ${token}`),
    post: (body: object) =>
      request(server())
        .post(`${API}/admin/license-claims${path}`)
        .set("Authorization", `Bearer ${token}`)
        .send(body),
  });
  const claimOf = (userId: string) =>
    prisma.licenseClaim.findUniqueOrThrow({ where: { userId } });

  it("links a licence nobody ever held as soon as the attestation matches, without storing it", async () => {
    const user = await createUser();
    const number = await createLicence("FREE");
    const before = await prisma.license.findUniqueOrThrow({
      where: { number },
    });

    const res = await submit(user.token, number).expect(201);

    expect(res.body).toMatchObject({ hasLicense: true, status: "APPROVED" });
    expect(ocr.matchLicenseProof).toHaveBeenLastCalledWith(expect.any(Buffer), {
      licenseNumber: number,
      firstName: "Léa",
      lastName: "Martin",
    });
    const after = await prisma.license.findUniqueOrThrow({ where: { number } });
    expect(after.userId).toBe(user.id);
    // Fresh id: no QR code of the past designates this account (#881).
    expect(after.id).not.toBe(before.id);
    expect(blobs.size).toBe(0);
    await expect(
      prisma.user.findUniqueOrThrow({
        where: { id: user.id },
        select: { clubName: true, category: true },
      }),
    ).resolves.toEqual({ clubName: "Club Preuve", category: "Latin" });
    // One licence per account.
    await submit(user.token, number).expect(409);
  });

  it.each([
    ["the number is not read", false, true],
    ["the name is not read", true, false],
  ])("waits for the staff when %s", async (_, numberMatches, nameMatches) => {
    match(numberMatches, nameMatches);
    const user = await createUser();
    const number = await createLicence("DOUBT");

    const res = await submit(user.token, number).expect(201);

    expect(res.body).toMatchObject({ hasLicense: false, status: "PENDING" });
    expect(await holderOf(number)).toBeNull();
    expect(blobs.size).toBe(1);
    // Under review: not replaced behind the back of the staff.
    await submit(user.token, number).expect(409);
    expect(blobs.size).toBe(1);
  });

  it("never links a held or released licence without a person, even on a perfect match", async () => {
    const holder = await createUser();
    const held = await createLicence("HELD", { userId: holder.id });
    const released = await createLicence("RELEASED", {
      releasedAt: new Date(),
    });
    for (const number of [held, released]) {
      const user = await createUser();
      const res = await submit(user.token, number).expect(201);
      // Same answer: nothing says whether another account holds it.
      expect(res.body).toMatchObject({ hasLicense: false, status: "PENDING" });
    }
    expect(await holderOf(held)).toBe(holder.id);
    expect(await holderOf(released)).toBeNull();
  });

  it("refuses an unknown or expired licence, and a missing file", async () => {
    const user = await createUser();
    await submit(user.token, `NOPE-${tag}`).expect(404);
    const expired = await createLicence("EXPIRED", {
      validUntil: new Date("2020-08-31T00:00:00Z"),
    });
    await submit(user.token, expired).expect(400);
    await request(server())
      .post(`${API}/licenses/claim`)
      .set("Authorization", `Bearer ${user.token}`)
      .field("licenseNumber", expired)
      .expect(400);
    await expect(
      prisma.licenseClaim.count({ where: { userId: user.id } }),
    ).resolves.toBe(0);
  });

  it("takes a licence back from the account that held it, only when confirmed", async () => {
    const staff = await createUser(UserRole.ADMIN);
    const holder = await createUser();
    const number = await createLicence("DISPUTE", {
      userId: holder.id,
    });
    await prisma.user.update({
      where: { id: holder.id },
      data: { birthDate: new Date("1990-01-01") },
    });
    const owner = await createUser();
    await submit(owner.token, number).expect(201);
    const claim = await claimOf(owner.id);

    const queue = await admin(staff.token).get().expect(200);
    expect(queue.body.data.map((c: { id: string }) => c.id)).toContain(
      claim.id,
    );
    const detail = await admin(staff.token, `/${claim.id}`).get().expect(200);
    expect(detail.body).toMatchObject({
      hasDocument: true,
      licence: { state: "HELD", holder: { id: holder.id } },
    });
    expect(JSON.stringify(detail.body)).not.toContain(claim.documentPath);
    const file = await admin(staff.token, `/${claim.id}/file`)
      .get()
      .expect(200);
    expect(file.headers["cache-control"]).toBe("no-store");

    await admin(staff.token, `/${claim.id}/approve`).post({}).expect(409);
    expect(await holderOf(number)).toBe(holder.id);
    expect((await claimOf(owner.id)).status).toBe(LicenseClaimStatus.PENDING);

    await admin(staff.token, `/${claim.id}/approve`)
      .post({ takeOver: true })
      .expect(200);

    expect(await holderOf(number)).toBe(owner.id);
    expect(await claimOf(owner.id)).toMatchObject({
      status: LicenseClaimStatus.APPROVED,
      documentPath: null,
      reviewedById: staff.id,
    });
    expect(blobs.size).toBe(0);
    await expect(
      prisma.user.findUniqueOrThrow({
        where: { id: holder.id },
        select: { birthDate: true },
      }),
    ).resolves.toEqual({ birthDate: null });
    // Decided: neither the file nor a second decision.
    await admin(staff.token, `/${claim.id}/file`).get().expect(410);
    await admin(staff.token, `/${claim.id}/reject`)
      .post({ reason: "OTHER" })
      .expect(409);
    const actions = await prisma.adminAuditLog.findMany({
      where: { targetId: claim.id },
      orderBy: { createdAt: "asc" },
    });
    expect(actions.map((a) => a.action)).toEqual([
      "LICENSE_CLAIM_VIEW",
      "LICENSE_CLAIM_DOCUMENT_VIEW",
      "LICENSE_CLAIM_APPROVE",
    ]);
    expect(JSON.stringify(actions)).not.toContain(number);
  });

  it("lets the licensee send another attestation after a refusal", async () => {
    match(true, false);
    const staff = await createUser(UserRole.ADMIN);
    const user = await createUser();
    const number = await createLicence("REFUSED");
    await submit(user.token, number).expect(201);
    const { id } = await claimOf(user.id);

    await admin(staff.token, `/${id}/reject`)
      .post({ reason: "ILLEGIBLE" })
      .expect(200);

    expect(blobs.size).toBe(0);
    const mine = await request(server())
      .get(`${API}/licenses/claim`)
      .set("Authorization", `Bearer ${user.token}`)
      .expect(200);
    expect(mine.body).toMatchObject({
      status: "REJECTED",
      rejectionReason: "ILLEGIBLE",
    });

    match(true, true);
    await submit(user.token, number).expect(201);
    expect(await holderOf(number)).toBe(user.id);
  });

  it("keeps the queue to administrators, and nobody decides their own request", async () => {
    const user = await createUser();
    await admin(user.token).get().expect(403);
    const staff = await createUser(UserRole.ADMIN);
    const claim = await prisma.licenseClaim.create({
      data: {
        userId: staff.id,
        licenseNumber: await createLicence("OWN"),
        status: LicenseClaimStatus.PENDING,
        submittedAt: new Date(),
      },
      select: { id: true },
    });
    await admin(staff.token, `/${claim.id}/approve`).post({}).expect(403);
  });

  it("accepts one of two attestations sent at once, and keeps no orphan file", async () => {
    match(false, false);
    const user = await createUser();
    const number = await createLicence("RACE");

    const statuses = (
      await Promise.all([
        submit(user.token, number),
        submit(user.token, number),
      ])
    ).map((r) => r.status);

    expect(statuses.sort()).toEqual([201, 409]);
    expect([...blobs]).toEqual([(await claimOf(user.id)).documentPath]);
  });

  it("links a licence to one account only when two proofs race", async () => {
    const number = await createLicence("RACE2");
    const users = await Promise.all([createUser(), createUser()]);

    const results = await Promise.all(
      users.map((u) => submit(u.token, number)),
    );

    const winners = results.filter((r) => r.body.hasLicense === true);
    expect(winners).toHaveLength(1);
    expect(users.map((u) => u.id)).toContain(await holderOf(number));
  });

  it("erases an attestation nobody examined for 90 days, and asks for it again", async () => {
    match(false, false);
    const recent = await createUser();
    const old = await createUser();
    await submit(recent.token, await createLicence("RECENT")).expect(201);
    await submit(old.token, await createLicence("OLD")).expect(201);
    await prisma.licenseClaim.update({
      where: { userId: old.id },
      data: { submittedAt: new Date(Date.now() - 91 * 86_400_000) },
    });

    await app.get(LicenseClaimRetentionService).purge();

    expect(await claimOf(old.id)).toMatchObject({
      status: LicenseClaimStatus.AWAITING_PROOF,
      documentPath: null,
    });
    const kept = await claimOf(recent.id);
    expect(kept.status).toBe(LicenseClaimStatus.PENDING);
    expect([...blobs]).toEqual([kept.documentPath]);
  });
});
