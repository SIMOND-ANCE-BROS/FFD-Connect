import { Alert } from "react-native";
import { CheckinListApi } from "../../../../services/api/checkin-list-api";
import { EntryQrApi } from "../../../../services/api/entry-qr-api";
import { enqueueMutation } from "../../../../services/offlineQueueStorage";
import type { PendingMutation } from "../../../../services/offlineQueueStorage";
import type { EntryQrKeySet } from "../../utils/entryQr";
import { loadEntryQrKeys, saveEntryQrKeys } from "../../utils/entryQrStorage";
import {
  loadCheckinList,
  saveCheckinList,
} from "../../utils/checkinListStorage";
import {
  loadCheckinPolicy,
  saveCheckinPolicy,
} from "../../utils/checkinPolicyStorage";
import { competitionsControllerFindOne } from "../../../../api/generated";
import api from "../../../../services/api";
import {
  loadQueue,
  removeMutations,
} from "../../../../services/offlineQueueStorage";
import {
  CHECKIN_KIND,
  checkInOffline,
  handleCheckinReplayError,
  OFFLINE_CHECKIN_MAX_AGE_MS,
  OFFLINE_CHECKIN_MESSAGES,
  OfflineCheckinExpiredError,
  purgeExpiredCheckins,
  refreshCheckinList,
  refreshCheckinPolicy,
  refreshEntryQrKeys,
  replayCheckin,
} from "../offlineCheckin";

jest.mock("../../../../services/api", () => ({
  __esModule: true,
  default: { post: jest.fn() },
}));
jest.mock("../../../../services/api/checkin-list-api", () => ({
  CheckinListApi: { get: jest.fn() },
}));
jest.mock("../../../../services/api/entry-qr-api", () => ({
  EntryQrApi: { getKeys: jest.fn() },
}));
jest.mock("../../../../services/offlineQueueStorage", () => ({
  enqueueMutation: jest.fn(),
  loadQueue: jest.fn(),
  removeMutations: jest.fn(),
}));
jest.mock("../../utils/entryQrStorage", () => ({
  loadEntryQrKeys: jest.fn(),
  saveEntryQrKeys: jest.fn(),
}));
jest.mock("../../utils/checkinListStorage", () => ({
  loadCheckinList: jest.fn(),
  purgeExpiredCheckinList: jest.fn(),
  saveCheckinList: jest.fn(),
}));
jest.mock("../../utils/checkinPolicyStorage", () => ({
  loadCheckinPolicy: jest.fn(),
  saveCheckinPolicy: jest.fn(),
}));
jest.mock("../../../../api/generated", () => ({
  competitionsControllerFindOne: jest.fn(),
}));
let mockGeneration = 0;
jest.mock("../../../../api/tokenStore", () => ({
  getSessionGeneration: () => mockGeneration,
  getSessionOwner: jest.fn(async () => "user-a"),
}));

/** Golden vector shared with the backend (see entryQr.test.ts). */
const KEY_SET: EntryQrKeySet = {
  version: 3,
  stepSeconds: 30,
  toleranceSteps: 1,
  keys: [
    {
      kid: "b3N-LHLYjEQ",
      publicKey: "9-F1bePZBCVLj1_wx1vDM4oUqMIMXMz2xnV_qPPSWMU",
      active: true,
    },
  ],
};
const STEP = 59612345;
const QR = JSON.stringify({
  v: 3,
  k: "b3N-LHLYjEQ",
  id: "FFD-123456",
  lid: "3f0c6d2e-1111-4222-8333-944445555666",
  nm: "DUPONT Jean",
  t: STEP,
  sig: "3h1jMAEGstTWD3uvtfG1NXqD0IR7dctIYDbx0B_lhnR4LbxgWl3h91Aurw1say6UvJav1q1iUT8TkHRukZERCg",
});
const NOW = new Date((STEP * 30 + 5) * 1000);

const loadKeys = loadEntryQrKeys as jest.Mock;
const enqueue = enqueueMutation as jest.Mock;
const loadPolicy = loadCheckinPolicy as jest.Mock;
const loadList = loadCheckinList as jest.Mock;

describe("offlineCheckin (#24)", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    loadKeys.mockResolvedValue(KEY_SET);
    enqueue.mockResolvedValue("enqueued");
    loadPolicy.mockResolvedValue(null);
    loadList.mockResolvedValue(null);
  });

  describe("refreshEntryQrKeys", () => {
    it("caches freshly downloaded keys", async () => {
      (EntryQrApi.getKeys as jest.Mock).mockResolvedValue(KEY_SET);
      await expect(refreshEntryQrKeys()).resolves.toBe(KEY_SET);
      expect(saveEntryQrKeys).toHaveBeenCalledWith(KEY_SET);
    });

    it("falls back to the cache offline or when the feature is off", async () => {
      (EntryQrApi.getKeys as jest.Mock).mockResolvedValueOnce(null);
      await expect(refreshEntryQrKeys()).resolves.toBe(KEY_SET);
      (EntryQrApi.getKeys as jest.Mock).mockResolvedValueOnce({
        ...KEY_SET,
        keys: [],
      });
      await expect(refreshEntryQrKeys()).resolves.toBe(KEY_SET);
      expect(saveEntryQrKeys).not.toHaveBeenCalled();
    });
  });

  describe("refreshCheckinPolicy (#668)", () => {
    const findOne = competitionsControllerFindOne as jest.Mock;

    it("caches the policy downloaded from the public competition endpoint", async () => {
      findOne.mockResolvedValue({ data: { requireRotatingQr: true } });
      await expect(refreshCheckinPolicy("c1")).resolves.toBe(true);
      expect(findOne).toHaveBeenCalledWith({ path: { id: "c1" } });
      expect(saveCheckinPolicy).toHaveBeenCalledWith("c1", {
        requireRotatingQr: true,
      });
    });

    it("falls back to the cached policy offline", async () => {
      findOne.mockRejectedValue(new Error("Network Error"));
      loadPolicy.mockResolvedValue({ requireRotatingQr: true });
      await expect(refreshCheckinPolicy("c1")).resolves.toBe(true);
      expect(saveCheckinPolicy).not.toHaveBeenCalled();
    });

    it("keeps the cache when the answer carries no policy (older backend)", async () => {
      findOne.mockResolvedValue({ data: {} });
      loadPolicy.mockResolvedValue(null);
      await expect(refreshCheckinPolicy("c1")).resolves.toBeNull();
      expect(saveCheckinPolicy).not.toHaveBeenCalled();
    });
  });

  describe("entrance list (#1365)", () => {
    const LICENCE = "3f0c6d2e-1111-4222-8333-944445555666";
    const list = {
      paid: ["other"],
      unpaid: [] as string[],
      generatedAt: "2026-12-26T07:15:00.000Z",
      expiresAt: "2026-12-26T23:00:00.000Z",
    };
    const scan = () =>
      checkInOffline({
        qrData: QR,
        endpoint: "POST /competitions/c1/checkin",
        competitionId: "c1",
        now: NOW,
      });

    it.each([
      ["PAID", { ...list, paid: [LICENCE] }],
      ["UNPAID", { ...list, unpaid: [LICENCE] }],
      ["NOT_LISTED", list],
    ])("says %s and still queues the check-in", async (registration, kept) => {
      loadList.mockResolvedValue(kept);
      await expect(scan()).resolves.toMatchObject({
        status: "VALID",
        queued: true,
        registration,
        listGeneratedAt: list.generatedAt,
      });
      expect(loadList).toHaveBeenCalledWith("c1", NOW);
    });

    it.each([null, { ...list, paid: [] }])(
      "says nothing of the registration without a list, or an empty one",
      async (kept) => {
        loadList.mockResolvedValue(kept);
        const result = await scan();
        expect(result.status).toBe("VALID");
        expect(result.registration).toBeUndefined();
      },
    );

    it("keeps the downloaded list, with the volunteer link when there is one", async () => {
      (CheckinListApi.get as jest.Mock).mockResolvedValue(list);
      await refreshCheckinList("c1", "link");
      expect(CheckinListApi.get).toHaveBeenCalledWith("c1", "link");
      expect(saveCheckinList).toHaveBeenCalledWith("c1", list);
    });

    it("keeps the former list when there is no answer", async () => {
      (CheckinListApi.get as jest.Mock).mockResolvedValue(null);
      await refreshCheckinList("c1");
      expect(saveCheckinList).not.toHaveBeenCalled();
    });

    it("drops the answer when the account changed meanwhile (#902)", async () => {
      (CheckinListApi.get as jest.Mock).mockImplementation(async () => {
        mockGeneration += 1;
        return list;
      });
      await refreshCheckinList("c1");
      expect(saveCheckinList).not.toHaveBeenCalled();
      mockGeneration = 0;
    });
  });

  describe("checkInOffline — rotating QR mandatory (#668)", () => {
    const STATIC_V2 = JSON.stringify({
      v: 2,
      id: "FFD-123456",
      lid: "3f0c6d2e-1111-4222-8333-944445555666",
      exp: "2027-01-01",
      sig: "abc",
    });

    it("refuses a static QR with the server's reason, without queuing", async () => {
      loadPolicy.mockResolvedValue({ requireRotatingQr: true });
      const result = await checkInOffline({
        qrData: STATIC_V2,
        endpoint: "POST /competitions/c1/checkin",
        competitionId: "c1",
        now: NOW,
      });
      expect(result).toEqual({ status: "STATIC_QR_REFUSED", queued: false });
      expect(loadPolicy).toHaveBeenCalledWith("c1");
      expect(enqueue).not.toHaveBeenCalled();
      expect(OFFLINE_CHECKIN_MESSAGES.STATIC_QR_REFUSED).toBe(
        "QR statique refusé : présentez le QR tournant de l'E-Licence",
      );
    });

    it("refuses it even before the keys were ever downloaded", async () => {
      loadPolicy.mockResolvedValue({ requireRotatingQr: true });
      loadKeys.mockResolvedValue(null);
      const result = await checkInOffline({
        qrData: "FFD-123456",
        endpoint: "POST /competitions/c1/checkin",
        competitionId: "c1",
        now: NOW,
      });
      expect(result.status).toBe("STATIC_QR_REFUSED");
    });

    it("still asks for a network check when the competition does not require it", async () => {
      loadPolicy.mockResolvedValue({ requireRotatingQr: false });
      const result = await checkInOffline({
        qrData: STATIC_V2,
        endpoint: "POST /competitions/c1/checkin",
        competitionId: "c1",
        now: NOW,
      });
      expect(result.status).toBe("NOT_ENTRY_QR");
    });

    it("verifies the rotating QR as usual, without reading the policy", async () => {
      loadPolicy.mockResolvedValue({ requireRotatingQr: true });
      const result = await checkInOffline({
        qrData: QR,
        endpoint: "POST /competitions/c1/checkin",
        competitionId: "c1",
        now: NOW,
      });
      expect(result).toMatchObject({ status: "VALID", queued: true });
      expect(loadPolicy).not.toHaveBeenCalled();
    });
  });

  describe("checkInOffline", () => {
    it("verifies a fresh QR and queues the check-in with its scan time", async () => {
      const result = await checkInOffline({
        qrData: QR,
        endpoint: "POST /competitions/c1/checkin",
        competitionId: "c1",
        now: NOW,
      });
      expect(result).toEqual({
        status: "VALID",
        holderName: "DUPONT Jean",
        licenseNumber: "FFD-123456",
        queued: true,
      });
      expect(enqueue).toHaveBeenCalledWith(
        {
          endpoint: "POST /competitions/c1/checkin",
          payload: { qrData: QR, scannedAt: NOW.toISOString() },
          queryKeysToInvalidate: [],
          kind: CHECKIN_KIND,
          collapseKey: "checkin:c1:3f0c6d2e-1111-4222-8333-944445555666",
          meta: { holderName: "DUPONT Jean" },
          owner: "user-a",
        },
        expect.any(Function),
      );
    });

    describe("session binding (#902)", () => {
      afterEach(() => {
        mockGeneration = 0;
      });

      it("never queues a scan started under another identity", async () => {
        const startedIn = mockGeneration;
        mockGeneration += 2; // logout, or either end of a support access
        await expect(
          checkInOffline({
            qrData: QR,
            endpoint: "POST /competitions/c1/checkin",
            competitionId: "c1",
            now: NOW,
            sessionGeneration: startedIn,
          }),
        ).rejects.toMatchObject({ name: "SessionChangedError" });
        expect(enqueue).not.toHaveBeenCalled();
      });

      it("never queues a scan while an identity change is under way", async () => {
        mockGeneration = 1;
        await expect(
          checkInOffline({
            qrData: QR,
            endpoint: "POST /competitions/c1/checkin",
            competitionId: "c1",
            now: NOW,
          }),
        ).rejects.toMatchObject({ name: "SessionChangedError" });
        expect(enqueue).not.toHaveBeenCalled();
      });

      it("hands the queue a guard that refuses once the identity moved on", async () => {
        await checkInOffline({
          qrData: QR,
          endpoint: "POST /competitions/c1/checkin",
          competitionId: "c1",
          now: NOW,
        });
        const isCurrent = enqueue.mock.calls[0][1] as () => boolean;
        expect(isCurrent()).toBe(true);
        mockGeneration += 2;
        expect(isCurrent()).toBe(false);
      });
    });

    it("adds the volunteer fields to the queued payload", async () => {
      await checkInOffline({
        qrData: QR,
        endpoint: "POST /competitions/checkin/volunteer",
        payload: { competitionId: "c1", token: "t" },
        competitionId: "c1",
        now: NOW,
      });
      expect(enqueue.mock.calls[0][0].payload).toEqual({
        competitionId: "c1",
        token: "t",
        qrData: QR,
        scannedAt: NOW.toISOString(),
      });
    });

    it("counts a second scan of the same licence as queued", async () => {
      enqueue.mockResolvedValue("duplicate");
      const result = await checkInOffline({
        qrData: QR,
        endpoint: "POST /competitions/c1/checkin",
        competitionId: "c1",
        now: NOW,
      });
      expect(result.queued).toBe(true);
    });

    it("reports a collapsed entry as not queued", async () => {
      enqueue.mockResolvedValue("collapsed");
      const result = await checkInOffline({
        qrData: QR,
        endpoint: "POST /competitions/c1/checkin",
        competitionId: "c1",
        now: NOW,
      });
      expect(result.queued).toBe(false);
    });

    it("only verifies when nothing can be queued", async () => {
      const result = await checkInOffline({
        qrData: QR,
        endpoint: null,
        now: NOW,
      });
      expect(result).toMatchObject({ status: "VALID", queued: false });
      expect(enqueue).not.toHaveBeenCalled();
    });

    it("never queues a stale QR", async () => {
      const result = await checkInOffline({
        qrData: QR,
        endpoint: "POST /competitions/c1/checkin",
        competitionId: "c1",
        now: new Date((STEP + 4) * 30 * 1000),
      });
      expect(result).toEqual({
        status: "STALE",
        holderName: "DUPONT Jean",
        licenseNumber: "FFD-123456",
        queued: false,
      });
      expect(enqueue).not.toHaveBeenCalled();
    });

    it("cannot vouch for a static QR", async () => {
      const result = await checkInOffline({
        qrData: '{"v":2,"id":"FFD-1"}',
        endpoint: "POST /competitions/c1/checkin",
        competitionId: "c1",
        now: NOW,
      });
      expect(result).toEqual({
        status: "NOT_ENTRY_QR",
        holderName: undefined,
        licenseNumber: undefined,
        queued: false,
      });
    });

    it("says so when no key was ever downloaded", async () => {
      loadKeys.mockResolvedValue(null);
      await expect(
        checkInOffline({ qrData: QR, endpoint: null, now: NOW }),
      ).resolves.toEqual({ status: "NO_KEYS", queued: false });
      loadKeys.mockResolvedValue({ ...KEY_SET, keys: [] });
      await expect(
        checkInOffline({ qrData: QR, endpoint: null }),
      ).resolves.toEqual({ status: "NO_KEYS", queued: false });
    });
  });

  describe("handleCheckinReplayError", () => {
    const mutation = (meta?: Record<string, string>): PendingMutation => ({
      id: "m1",
      endpoint: "POST /competitions/c1/checkin",
      payload: {},
      queryKeysToInvalidate: [],
      enqueuedAt: 0,
      kind: CHECKIN_KIND,
      meta,
    });
    const httpError = (status: number, message?: string) => ({
      response: { status, data: message ? { message } : {} },
    });

    beforeEach(() => {
      jest.spyOn(Alert, "alert").mockImplementation(() => {});
    });

    it("leaves other kinds to their own handler", () => {
      expect(
        handleCheckinReplayError(
          { ...mutation(), kind: "registration" },
          httpError(400),
        ),
      ).toBeUndefined();
    });

    it.each([null, 408, 429, 500, 503])(
      "retries a transient failure (%p)",
      (status) => {
        const err =
          status === null ? new Error("Network Error") : httpError(status);
        expect(handleCheckinReplayError(mutation(), err)).toBe("retry");
        expect(Alert.alert).not.toHaveBeenCalled();
      },
    );

    it("drops a refusal and tells the staff who was refused and why", () => {
      expect(
        handleCheckinReplayError(
          mutation({ holderName: "DUPONT Jean" }),
          httpError(404, "Aucune inscription confirmée pour cette compétition"),
        ),
      ).toBe("drop");
      expect(Alert.alert).toHaveBeenCalledWith(
        "Check-in hors ligne refusé",
        "DUPONT Jean : Aucune inscription confirmée pour cette compétition",
      );
    });

    it("drops a refusal without message", () => {
      expect(handleCheckinReplayError(mutation(), httpError(400))).toBe("drop");
      expect(Alert.alert).toHaveBeenCalledWith(
        "Check-in hors ligne refusé",
        "refusé par le serveur",
      );
    });

    it("drops an expired replay and says so", () => {
      expect(
        handleCheckinReplayError(
          mutation({ holderName: "DUPONT Jean" }),
          new OfflineCheckinExpiredError(),
        ),
      ).toBe("drop");
      expect(Alert.alert).toHaveBeenCalledWith(
        "Check-in hors ligne refusé",
        `DUPONT Jean : ${OFFLINE_CHECKIN_MESSAGES.REPLAY_EXPIRED}`,
      );
    });
  });

  describe("replayCheckin", () => {
    const NOW_MS = Date.parse("2026-10-16T12:00:00.000Z");
    const queued = (ageMs: number): PendingMutation => ({
      id: "m1",
      endpoint: "POST /competitions/checkin/volunteer",
      payload: { token: "t", qrData: "qr" },
      queryKeysToInvalidate: [],
      enqueuedAt: NOW_MS - ageMs,
      kind: CHECKIN_KIND,
      meta: { holderName: "DUPONT Jean" },
    });
    const request = (m: PendingMutation) => ({
      endpoint: m.endpoint,
      payload: m.payload,
      sessionGeneration: 6,
    });
    const post = api.post as jest.Mock;

    beforeEach(() => {
      jest.spyOn(Alert, "alert").mockImplementation(() => {});
    });

    it("sends a recent entry to its endpoint, silently on success", async () => {
      post.mockResolvedValue({
        data: { registrations: [{ status: "SUCCESS" }] },
      });
      const m = queued(60_000);
      await replayCheckin(request(m), m, new Date(NOW_MS));
      expect(post).toHaveBeenCalledWith(
        "/competitions/checkin/volunteer",
        { token: "t", qrData: "qr" },
        // Bound to the replay batch's identity (#902).
        { _sessionGeneration: 6 },
      );
      expect(Alert.alert).not.toHaveBeenCalled();
    });

    it("warns that the token may have been used twice on ALREADY_CHECKED_IN", async () => {
      post.mockResolvedValue({
        data: { registrations: [{ status: "ALREADY_CHECKED_IN" }] },
      });
      const m = queued(60_000);
      await replayCheckin(request(m), m, new Date(NOW_MS));
      expect(Alert.alert).toHaveBeenCalledWith(
        OFFLINE_CHECKIN_MESSAGES.ALREADY_CHECKED_IN_TITLE,
        `DUPONT Jean ${OFFLINE_CHECKIN_MESSAGES.ALREADY_CHECKED_IN}`,
      );
    });

    it("names nobody when the entry has no holder, and tolerates an empty answer", async () => {
      post.mockResolvedValueOnce({
        data: { registrations: [{ status: "ALREADY_CHECKED_IN" }] },
      });
      const m = { ...queued(0), meta: undefined };
      await replayCheckin(request(m), m, new Date(NOW_MS));
      expect(Alert.alert).toHaveBeenCalledWith(
        OFFLINE_CHECKIN_MESSAGES.ALREADY_CHECKED_IN_TITLE,
        `Ce licencié ${OFFLINE_CHECKIN_MESSAGES.ALREADY_CHECKED_IN}`,
      );
      post.mockResolvedValueOnce({ data: {} });
      await expect(
        replayCheckin(request(m), m, new Date(NOW_MS)),
      ).resolves.toBeUndefined();
    });

    it("never sends an entry older than 12 h", async () => {
      const m = queued(OFFLINE_CHECKIN_MAX_AGE_MS + 1);
      await expect(
        replayCheckin(request(m), m, new Date(NOW_MS)),
      ).rejects.toBeInstanceOf(OfflineCheckinExpiredError);
      expect(post).not.toHaveBeenCalled();
    });

    it("purges expired check-ins (and their volunteer tokens) only", async () => {
      (loadQueue as jest.Mock).mockResolvedValue([
        queued(OFFLINE_CHECKIN_MAX_AGE_MS + 1),
        { ...queued(60_000), id: "fresh" },
        {
          ...queued(OFFLINE_CHECKIN_MAX_AGE_MS + 1),
          id: "registration",
          kind: "registration",
        },
      ]);
      await expect(purgeExpiredCheckins(new Date(NOW_MS))).resolves.toBe(1);
      expect(removeMutations).toHaveBeenCalledWith(["m1"]);
      (loadQueue as jest.Mock).mockResolvedValue([]);
      await expect(purgeExpiredCheckins()).resolves.toBe(0);
    });
  });
});
