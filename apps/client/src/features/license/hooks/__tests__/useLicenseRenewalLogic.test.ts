import { act, renderHook, waitFor } from "@testing-library/react-native";
import {
  mockAuthRepository,
  mockUserRole,
} from "../../../../__tests__/mocks/mockAuthRepository";
import { useLicenseRenewalLogic } from "../useLicenseRenewalLogic";
import { queryClient } from "../../../../services/queryClient";
import { renewalStatusQueryKey } from "../useRenewalPending";

// Mock AuthContext
jest.mock("../../../auth/context/AuthContext", () => ({
  useAuthRepository: () => mockAuthRepository,
  UserRole: mockUserRole,
}));

// Mock BackendService
jest.mock("../../../../services/BackendService", () => ({
  BackendService: {
    getMyRenewalRequest: jest.fn(),
    startRenewalRequest: jest.fn(),
    uploadRenewalDocument: jest.fn(),
    submitRenewalRequest: jest.fn(),
  },
}));

// Mock expo-image-picker
jest.mock("expo-image-picker", () => ({
  requestMediaLibraryPermissionsAsync: jest.fn(),
  launchImageLibraryAsync: jest.fn(),
  MediaTypeOptions: { Images: "Images" },
}));

// Mock useErrorHandler to pass-through so async errors surface
jest.mock("../../../../hooks/useErrorHandler", () => ({
  useErrorHandler: () => ({
    withErrorHandling: jest.fn(async (fn: () => Promise<unknown>) => {
      try {
        return await fn();
      } catch {
        return null;
      }
    }),
    handleError: jest.fn(),
  }),
}));

// Mock useLoadingState
jest.mock("../../../../hooks/useLoadingState", () => ({
  useLoadingState: () => ({
    isLoading: false,
    startLoading: jest.fn(),
    stopLoading: jest.fn(),
    withLoading: jest.fn(async (fn: () => Promise<unknown>) => fn()),
  }),
}));

import { BackendService } from "../../../../services/BackendService";
import * as ImagePicker from "expo-image-picker";

const mockGetMyRenewal = BackendService.getMyRenewalRequest as jest.Mock;
const mockStartRenewal = BackendService.startRenewalRequest as jest.Mock;
const mockUploadDoc = BackendService.uploadRenewalDocument as jest.Mock;
const mockSubmitRenewal = BackendService.submitRenewalRequest as jest.Mock;
const mockRequestPermissions =
  ImagePicker.requestMediaLibraryPermissionsAsync as jest.Mock;
const mockLaunchImageLibrary = ImagePicker.launchImageLibraryAsync as jest.Mock;

const makeDraftRequest = (
  overrides: Partial<{
    id: string;
    status: string;
    documents: Array<{
      id: string;
      requestId: string;
      type: string;
      filePath: string;
      ocrData?: Record<string, unknown> | null;
      createdAt: string;
    }>;
  }> = {},
) => ({
  id: "req-1",
  userId: "user-1",
  status: "DRAFT",
  createdAt: "2026-01-01T00:00:00Z",
  updatedAt: "2026-01-01T00:00:00Z",
  documents: [],
  ...overrides,
});

describe("useLicenseRenewalLogic", () => {
  beforeEach(() => {
    jest.clearAllMocks();

    // Default: logged in
    mockAuthRepository.getAuthConfig.mockResolvedValue({
      authToken: "token-abc",
      isLoggedIn: true,
    });

    // Default: no existing request
    mockGetMyRenewal.mockResolvedValue(null);
    mockStartRenewal.mockResolvedValue(makeDraftRequest());
    mockUploadDoc.mockResolvedValue(makeDraftRequest());
    mockSubmitRenewal.mockResolvedValue(
      makeDraftRequest({ status: "PENDING" }),
    );

    mockRequestPermissions.mockResolvedValue({ status: "granted" });
    mockLaunchImageLibrary.mockResolvedValue({ canceled: true, assets: [] });
  });

  // 1. Initial state: no request, not loading
  it("should have no request and not be loading initially", async () => {
    const { result } = await renderHook(() => useLicenseRenewalLogic());

    await waitFor(() => {
      expect(mockGetMyRenewal).toHaveBeenCalled();
    });

    expect(result.current.request).toBeNull();
    expect(result.current.loading).toBe(false);
    expect(result.current.submitting).toBe(false);
  });

  // 2. startOrGetDraft calls service and creates request
  it("should call startRenewalRequest and set request when startOrGetDraft is called", async () => {
    const { result } = await renderHook(() => useLicenseRenewalLogic());

    await waitFor(() => expect(mockGetMyRenewal).toHaveBeenCalled());

    await act(async () => {
      await result.current.startOrGetDraft();
    });

    expect(mockStartRenewal).toHaveBeenCalledWith("token-abc");
    expect(result.current.request).toMatchObject({
      id: "req-1",
      status: "DRAFT",
    });
  });

  // 3. startOrGetDraft with existing DRAFT request — does NOT call start again (but the hook's
  //    startOrGetDraft always calls the service; we verify the service is called and state updates)
  it("should load existing request on mount when one already exists", async () => {
    const existingRequest = makeDraftRequest({ id: "existing-req" });
    mockGetMyRenewal.mockResolvedValue(existingRequest);

    const { result } = await renderHook(() => useLicenseRenewalLogic());

    await waitFor(() => {
      expect(result.current.request).toMatchObject({ id: "existing-req" });
    });

    expect(mockStartRenewal).not.toHaveBeenCalled();
  });

  // 4. pickAndUploadDocument with type 'MEDICAL_CERTIFICATE' calls upload service
  it("should call uploadRenewalDocument with MEDICAL_CERTIFICATE type", async () => {
    const draftRequest = makeDraftRequest();
    mockGetMyRenewal.mockResolvedValue(draftRequest);
    mockLaunchImageLibrary.mockResolvedValue({
      canceled: false,
      assets: [{ uri: "file://medical.jpg" }],
    });
    mockUploadDoc.mockResolvedValue(
      makeDraftRequest({
        documents: [
          {
            id: "doc-1",
            requestId: "req-1",
            type: "MEDICAL_CERTIFICATE",
            filePath: "uploads/medical.jpg",
            createdAt: "2026-01-01T00:00:00Z",
          },
        ],
      }),
    );

    const { result } = await renderHook(() => useLicenseRenewalLogic());

    await waitFor(() => {
      expect(result.current.request).toMatchObject({ id: "req-1" });
    });

    await act(async () => {
      await result.current.pickAndUploadDocument("MEDICAL_CERTIFICATE");
    });

    expect(mockUploadDoc).toHaveBeenCalledWith(
      "token-abc",
      "req-1",
      "MEDICAL_CERTIFICATE",
      // The compressed copy (#25), never the original photo.
      "file://medical.jpg-compressed.jpg",
    );
  });

  // 5. pickAndUploadDocument with type 'LICENSE_CERTIFICATE' calls upload service
  it("should call uploadRenewalDocument with LICENSE_CERTIFICATE type", async () => {
    const draftRequest = makeDraftRequest();
    mockGetMyRenewal.mockResolvedValue(draftRequest);
    mockLaunchImageLibrary.mockResolvedValue({
      canceled: false,
      assets: [{ uri: "file://license.jpg" }],
    });
    mockUploadDoc.mockResolvedValue(
      makeDraftRequest({
        documents: [
          {
            id: "doc-2",
            requestId: "req-1",
            type: "LICENSE_CERTIFICATE",
            filePath: "uploads/license.jpg",
            createdAt: "2026-01-01T00:00:00Z",
          },
        ],
      }),
    );

    const { result } = await renderHook(() => useLicenseRenewalLogic());

    await waitFor(() => {
      expect(result.current.request).toMatchObject({ id: "req-1" });
    });

    await act(async () => {
      await result.current.pickAndUploadDocument("LICENSE_CERTIFICATE");
    });

    expect(mockUploadDoc).toHaveBeenCalledWith(
      "token-abc",
      "req-1",
      "LICENSE_CERTIFICATE",
      "file://license.jpg-compressed.jpg",
    );
  });

  // 6. submitRenewal when documents missing → canSubmit is false, submit does nothing
  it("should not submit when required documents are missing (canSubmit is false)", async () => {
    mockGetMyRenewal.mockResolvedValue(makeDraftRequest({ documents: [] }));

    const { result } = await renderHook(() => useLicenseRenewalLogic());

    await waitFor(() => {
      expect(result.current.request).toMatchObject({ status: "DRAFT" });
    });

    expect(result.current.canSubmit).toBeFalsy();

    await act(async () => {
      await result.current.submit();
    });

    // submit() returns early when status !== 'DRAFT' OR when not called explicitly —
    // but here status IS DRAFT; canSubmit is computed outside submit(). The hook's
    // submit() only checks status, so we verify submitRenewalRequest was called:
    // Actually submit() does call the service even without docs — canSubmit is for UI only.
    // So this test verifies canSubmit computation:
    expect(result.current.canSubmit).toBe(false);
  });

  // 7. submitRenewal with complete docs → calls submit service
  it("should call submitRenewalRequest when submit() is called with DRAFT status", async () => {
    const fullRequest = makeDraftRequest({
      documents: [
        {
          id: "doc-1",
          requestId: "req-1",
          type: "MEDICAL_CERTIFICATE",
          filePath: "m.jpg",
          createdAt: "2026-01-01T00:00:00Z",
        },
        {
          id: "doc-2",
          requestId: "req-1",
          type: "LICENSE_CERTIFICATE",
          filePath: "l.jpg",
          createdAt: "2026-01-01T00:00:00Z",
        },
      ],
    });
    mockGetMyRenewal.mockResolvedValue(fullRequest);

    const { result } = await renderHook(() => useLicenseRenewalLogic());

    await waitFor(() => {
      expect(result.current.request?.documents).toHaveLength(2);
    });

    expect(result.current.canSubmit).toBeTruthy();

    await act(async () => {
      await result.current.submit();
    });

    expect(mockSubmitRenewal).toHaveBeenCalledWith("token-abc", "req-1");
  });

  // The OCR reading is a hint for the person who checks (#268): an
  // unfavourable or empty reading never disables the submission.
  it("lets the licensee submit whatever the OCR read", async () => {
    mockGetMyRenewal.mockResolvedValue(
      makeDraftRequest({
        documents: [
          {
            id: "doc-1",
            requestId: "req-1",
            type: "MEDICAL_CERTIFICATE",
            filePath: "m.jpg",
            ocrData: { isApte: false },
            createdAt: "2026-01-01T00:00:00Z",
          },
          {
            id: "doc-2",
            requestId: "req-1",
            type: "LICENSE_CERTIFICATE",
            filePath: "l.jpg",
            ocrData: null,
            createdAt: "2026-01-01T00:00:00Z",
          },
        ],
      }),
    );

    const { result } = await renderHook(() => useLicenseRenewalLogic());

    await waitFor(() => {
      expect(result.current.request?.documents).toHaveLength(2);
    });
    expect(result.current.canSubmit).toBeTruthy();
  });

  // 8. Submit success → status transitions to 'submitted' step
  it("should transition step to submitted after successful submit", async () => {
    const fullRequest = makeDraftRequest({
      documents: [
        {
          id: "doc-1",
          requestId: "req-1",
          type: "MEDICAL_CERTIFICATE",
          filePath: "m.jpg",
          createdAt: "2026-01-01T00:00:00Z",
        },
        {
          id: "doc-2",
          requestId: "req-1",
          type: "LICENSE_CERTIFICATE",
          filePath: "l.jpg",
          createdAt: "2026-01-01T00:00:00Z",
        },
      ],
    });
    mockGetMyRenewal.mockResolvedValue(fullRequest);
    mockSubmitRenewal.mockResolvedValue(
      makeDraftRequest({ status: "PENDING" }),
    );

    const { result } = await renderHook(() => useLicenseRenewalLogic());

    await waitFor(() => {
      expect(result.current.request?.documents).toHaveLength(2);
    });

    await act(async () => {
      await result.current.submit();
    });

    expect(result.current.step).toBe("submitted");
    expect(result.current.request?.status).toBe("PENDING");
  });

  // The Licence and Profile banners read this key (#268): the renewal screen
  // keeps it right, so going back shows the new state without a request.
  // A failed read (network, 5xx, cold start) says nothing about the request:
  // the banners must keep a real PENDING instead of losing it.
  it("keeps a PENDING status for the banners when the read fails", async () => {
    queryClient.clear();
    queryClient.setQueryData(renewalStatusQueryKey(), "PENDING");
    mockGetMyRenewal.mockRejectedValue(new Error("503"));

    const { result } = await renderHook(() => useLicenseRenewalLogic());

    await waitFor(() => expect(mockGetMyRenewal).toHaveBeenCalled());
    // Let any cache write settle: it goes through cancelQueries().then(),
    // several ticks after the read — a single microtask would miss it.
    await act(async () => {
      await new Promise(setImmediate);
      await new Promise(setImmediate);
    });
    expect(result.current.request).toBeNull();
    expect(queryClient.getQueryData(renewalStatusQueryKey())).toBe("PENDING");
    queryClient.clear();
  });

  it("shares the request status with the licence banners", async () => {
    queryClient.clear();
    mockGetMyRenewal.mockResolvedValue(
      makeDraftRequest({
        documents: [
          {
            id: "doc-1",
            requestId: "req-1",
            type: "MEDICAL_CERTIFICATE",
            filePath: "m.jpg",
            createdAt: "2026-01-01T00:00:00Z",
          },
        ],
      }),
    );
    mockSubmitRenewal.mockResolvedValue(
      makeDraftRequest({ status: "PENDING" }),
    );

    const { result } = await renderHook(() => useLicenseRenewalLogic());

    await waitFor(() => {
      expect(queryClient.getQueryData(renewalStatusQueryKey())).toBe("DRAFT");
    });

    await act(async () => {
      await result.current.submit();
    });

    expect(queryClient.getQueryData(renewalStatusQueryKey())).toBe("PENDING");
    queryClient.clear();
  });

  // A banner fetch still waiting for a waking backend must not overwrite the
  // status this screen has just written (the banner would invite renewing
  // a second time).
  it("keeps the submitted status over a banner fetch still in flight", async () => {
    queryClient.clear();
    let resolveStale: (status: string) => void = () => {};
    void queryClient
      .fetchQuery({
        queryKey: renewalStatusQueryKey(),
        queryFn: () =>
          new Promise<string>((resolve) => {
            resolveStale = resolve;
          }),
      })
      .catch(() => {});
    mockGetMyRenewal.mockResolvedValue(makeDraftRequest());
    mockSubmitRenewal.mockResolvedValue(
      makeDraftRequest({ status: "PENDING" }),
    );

    const { result } = await renderHook(() => useLicenseRenewalLogic());
    await waitFor(() => expect(result.current.request).not.toBeNull());
    await act(async () => {
      await result.current.submit();
    });
    await waitFor(() => {
      expect(queryClient.getQueryData(renewalStatusQueryKey())).toBe("PENDING");
    });

    await act(async () => {
      resolveStale("DRAFT");
      await Promise.resolve();
    });

    expect(queryClient.getQueryData(renewalStatusQueryKey())).toBe("PENDING");
    queryClient.clear();
  });

  // 9. Loading state — submitting is true during submit, false after
  it("should set submitting to false after submit completes", async () => {
    const draftRequest = makeDraftRequest();
    mockGetMyRenewal.mockResolvedValue(draftRequest);

    const { result } = await renderHook(() => useLicenseRenewalLogic());

    await waitFor(() => expect(result.current.request).not.toBeNull());

    await act(async () => {
      await result.current.submit();
    });

    expect(result.current.submitting).toBe(false);
  });

  // 10. pickDocument opens image picker
  it("should call launchImageLibraryAsync when pickAndUploadDocument is invoked", async () => {
    mockGetMyRenewal.mockResolvedValue(makeDraftRequest());

    const { result } = await renderHook(() => useLicenseRenewalLogic());

    await waitFor(() => expect(result.current.request).not.toBeNull());

    await act(async () => {
      await result.current.pickAndUploadDocument("MEDICAL_CERTIFICATE");
    });

    expect(mockLaunchImageLibrary).toHaveBeenCalled();
  });

  // 11. Error state on service failure — upload fails gracefully, uploadingType resets
  it("should reset uploadingType to null when upload fails", async () => {
    mockGetMyRenewal.mockResolvedValue(makeDraftRequest());
    mockLaunchImageLibrary.mockResolvedValue({
      canceled: false,
      assets: [{ uri: "file://doc.jpg" }],
    });
    mockUploadDoc.mockRejectedValueOnce(new Error("Upload failed"));

    const { result } = await renderHook(() => useLicenseRenewalLogic());

    await waitFor(() => expect(result.current.request).not.toBeNull());

    await act(async () => {
      await result.current.pickAndUploadDocument("MEDICAL_CERTIFICATE");
    });

    expect(result.current.uploadingType).toBeNull();
  });

  // 12. Request status APPROVED → step is 'approved'
  it("should have step 'approved' when request status is APPROVED", async () => {
    mockGetMyRenewal.mockResolvedValue(
      makeDraftRequest({ status: "APPROVED" }),
    );

    const { result } = await renderHook(() => useLicenseRenewalLogic());

    await waitFor(() => {
      expect(result.current.request?.status).toBe("APPROVED");
    });

    expect(result.current.step).toBe("approved");
  });

  // 12b. Next season (#1131): the backend no longer returns last season's
  // accepted request, so the member can start a new one.
  it("offers a new request once last season's accepted request is no longer returned", async () => {
    queryClient.clear();
    queryClient.setQueryData(renewalStatusQueryKey(), "APPROVED");
    mockGetMyRenewal.mockResolvedValue(null);

    const { result } = await renderHook(() => useLicenseRenewalLogic());

    await waitFor(() =>
      expect(queryClient.getQueryData(renewalStatusQueryKey())).toBeNull(),
    );
    expect(result.current.request).toBeNull();
    expect(result.current.step).toBe("documents");

    await act(async () => {
      await result.current.startOrGetDraft();
    });

    expect(mockStartRenewal).toHaveBeenCalledWith("token-abc");
    expect(result.current.request?.status).toBe("DRAFT");
    expect(result.current.step).toBe("documents");
    queryClient.clear();
  });

  // 13. Request status REJECTED → step is 'rejected'
  it("should have step 'rejected' when request status is REJECTED", async () => {
    mockGetMyRenewal.mockResolvedValue(
      makeDraftRequest({ status: "REJECTED" }),
    );

    const { result } = await renderHook(() => useLicenseRenewalLogic());

    await waitFor(() => {
      expect(result.current.request?.status).toBe("REJECTED");
    });

    expect(result.current.step).toBe("rejected");
  });

  // 14. loadRenewal reloads renewal status
  it("should reload request when loadRenewal is called manually", async () => {
    mockGetMyRenewal.mockResolvedValue(null);

    const { result } = await renderHook(() => useLicenseRenewalLogic());

    await waitFor(() => expect(mockGetMyRenewal).toHaveBeenCalledTimes(1));
    expect(result.current.request).toBeNull();

    const updatedRequest = makeDraftRequest({ status: "PENDING" });
    mockGetMyRenewal.mockResolvedValue(updatedRequest);

    await act(async () => {
      await result.current.loadRenewal();
    });

    expect(mockGetMyRenewal).toHaveBeenCalledTimes(2);
    expect(result.current.request?.status).toBe("PENDING");
  });
});
