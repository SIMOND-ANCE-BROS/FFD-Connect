import { HttpService } from "@nestjs/axios";
import { HttpException, ServiceUnavailableException } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { Test, TestingModule } from "@nestjs/testing";
import { of, throwError } from "rxjs";
import { CircuitBreakerService } from "../common/circuit-breaker/circuit-breaker.service";
import { WdsfService } from "./wdsf.service";

describe("WdsfService", () => {
  let service: WdsfService;
  const mockHttpService = {
    get: jest.fn(),
  };

  const mockConfigService = {
    get: jest.fn(),
  };

  const mockCircuitBreakerService = {
    fire: jest
      .fn()
      .mockImplementation((_key: string, fn: () => unknown) => fn()),
  };

  beforeEach(async () => {
    jest.clearAllMocks();
    mockCircuitBreakerService.fire.mockImplementation(
      (_key: string, fn: () => unknown) => fn(),
    );

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        WdsfService,
        { provide: HttpService, useValue: mockHttpService },
        { provide: ConfigService, useValue: mockConfigService },
        { provide: CircuitBreakerService, useValue: mockCircuitBreakerService },
      ],
    }).compile();

    service = module.get<WdsfService>(WdsfService);
  });

  it("should be defined", () => {
    expect(service).toBeDefined();
  });

  describe("getAthleteByMin", () => {
    it("should throw ServiceUnavailableException if credentials are missing", async () => {
      mockConfigService.get.mockReturnValue(undefined);

      await expect(service.getAthleteByMin("12345")).rejects.toThrow(
        ServiceUnavailableException,
      );
    });

    it("should use API v2 with X-WDSF-API-KEY when WDSF_API_KEY is set", async () => {
      mockConfigService.get.mockImplementation((key: string) => {
        if (key === "WDSF_API_KEY") return "my-wdsf-token";
        return undefined;
      });

      const mockAthlete = {
        min: "99999",
        firstName: "Jane",
        lastName: "Smith",
        birthDate: "1995-05-05",
        country: { name: "Germany" },
        status: "Active",
        memberBody: { name: "WDSF" },
        ageGroup: "Adult",
        gender: "Female",
      };
      mockHttpService.get.mockReturnValue(of({ data: [mockAthlete] }));

      await service.getAthleteByMin("99999");

      expect(mockHttpService.get).toHaveBeenCalledWith(
        "https://api.wdsf.org/api/2/person?min=99999",
        {
          headers: {
            "X-WDSF-API-KEY": "my-wdsf-token",
            Accept:
              "application/vnd.worlddancesport.persons+json, application/vnd.worlddancesport.person+json",
          },
        },
      );
    });

    it("should return athlete data on success (Basic Auth v1)", async () => {
      mockConfigService.get.mockImplementation((key: string) => {
        if (key === "WDSF_USERNAME") return "user";
        if (key === "WDSF_PASSWORD") return "pass";
        return undefined;
      });

      const mockAthlete = {
        min: "12345",
        firstName: "John",
        lastName: "Doe",
        birthDate: "1990-01-01",
        country: { name: "France" },
        status: "Active",
        memberBody: { name: "FFD" },
        ageGroup: "Adult",
        gender: "Male",
      };

      mockHttpService.get.mockReturnValue(of({ data: [mockAthlete] }));

      const result = await service.getAthleteByMin("12345");

      expect(mockHttpService.get).toHaveBeenCalledWith(
        "https://services.worlddancesport.org/api/1/person?min=12345",
        expect.objectContaining({
          headers: expect.objectContaining({
            Authorization: expect.stringContaining("Basic "),
            Accept: "application/json",
          }),
        }),
      );
      expect(result).toEqual({
        firstName: "John",
        lastName: "Doe",
        licenseNumber: "12345",
        birthDate: "1990-01-01",
        country: "France",
        status: "Active",
        type: "Athlete's License",
        structure: "FFD - Fédération Française de Danse",
        validUntil: "Active",
        ageGroup: "Adult",
        gender: "Male",
      });
    });

    it("should throw HttpException 404 with message when athlete not found", async () => {
      mockConfigService.get.mockImplementation((key: string) => {
        if (key === "WDSF_USERNAME") return "user";
        if (key === "WDSF_PASSWORD") return "pass";
        return undefined;
      });

      mockHttpService.get.mockReturnValue(of({ data: [] }));

      const err = await service
        .getAthleteByMin("unknown")
        .catch((e: unknown) => e);
      expect(err).toBeInstanceOf(HttpException);
      expect((err as HttpException).getResponse()).toEqual({
        message: "Numéro MIN invalide ou introuvable.",
        code: "WDSF_ATHLETE_NOT_FOUND",
      });
      expect((err as HttpException).getStatus()).toBe(404);
    });

    it("propagates ServiceUnavailableException from circuit breaker", async () => {
      mockConfigService.get.mockImplementation((key: string) => {
        if (key === "WDSF_USERNAME") return "user";
        if (key === "WDSF_PASSWORD") return "pass";
        return undefined;
      });
      mockCircuitBreakerService.fire.mockRejectedValueOnce(
        new ServiceUnavailableException("wdsf unavailable"),
      );
      await expect(service.getAthleteByMin("12345")).rejects.toThrow(
        ServiceUnavailableException,
      );
    });

    it("should handle API errors", async () => {
      mockConfigService.get.mockImplementation((key: string) => {
        if (key === "WDSF_USERNAME") return "user";
        if (key === "WDSF_PASSWORD") return "pass";
        return undefined;
      });

      mockHttpService.get.mockReturnValue(
        throwError(() => ({
          response: { data: "Server Error", status: 500 },
          message: "Request failed",
        })),
      );

      await expect(service.getAthleteByMin("12345")).rejects.toThrow(
        HttpException,
      );
    });

    it("should throw HttpException 401 on unauthorized error", async () => {
      mockConfigService.get.mockImplementation((key: string) => {
        if (key === "WDSF_USERNAME") return "user";
        if (key === "WDSF_PASSWORD") return "pass";
        return undefined;
      });

      mockHttpService.get.mockReturnValue(
        throwError(() => ({
          response: {
            data: {
              error: "Unauthorized",
              message: "Invalid API key",
              statusCode: 401,
            },
            status: 401,
          },
          message: "Request failed with status code 401",
        })),
      );

      const err = await service
        .getAthleteByMin("12345")
        .catch((e: unknown) => e);
      expect(err).toBeInstanceOf(HttpException);
      expect((err as HttpException).getStatus()).toBe(401);
    });

    it("should throw HttpException 500 on server error", async () => {
      mockConfigService.get.mockImplementation((key: string) => {
        if (key === "WDSF_API_KEY") return "api-key";
        return undefined;
      });

      mockHttpService.get.mockReturnValue(
        throwError(() => ({
          response: { data: { error: "Internal Server Error" }, status: 500 },
          message: "Request failed with status code 500",
        })),
      );

      const err = await service
        .getAthleteByMin("12345")
        .catch((e: unknown) => e);
      expect(err).toBeInstanceOf(HttpException);
      expect((err as HttpException).getStatus()).toBe(500);
    });

    it("should throw on network timeout (ECONNABORTED)", async () => {
      mockConfigService.get.mockImplementation((key: string) => {
        if (key === "WDSF_USERNAME") return "user";
        if (key === "WDSF_PASSWORD") return "pass";
        return undefined;
      });

      const timeoutError = Object.assign(
        new Error("timeout of 5000ms exceeded"),
        {
          code: "ECONNABORTED",
        },
      );
      mockHttpService.get.mockReturnValue(throwError(() => timeoutError));

      await expect(service.getAthleteByMin("12345")).rejects.toThrow();
    });

    it("should throw on network connection refused (ECONNREFUSED)", async () => {
      mockConfigService.get.mockImplementation((key: string) => {
        if (key === "WDSF_USERNAME") return "user";
        if (key === "WDSF_PASSWORD") return "pass";
        return undefined;
      });

      const networkError = Object.assign(new Error("connect ECONNREFUSED"), {
        code: "ECONNREFUSED",
      });
      mockHttpService.get.mockReturnValue(throwError(() => networkError));

      await expect(service.getAthleteByMin("12345")).rejects.toThrow();
    });
  });

  describe("getAthleteByMin — erreurs HTTP", () => {
    beforeEach(() => {
      // Config with v1 credentials (username + password) so the service proceeds to HTTP
      mockConfigService.get.mockImplementation((key: string) => {
        if (key === "WDSF_USERNAME") return "user";
        if (key === "WDSF_PASSWORD") return "pass";
        return undefined;
      });
    });

    it("throws HttpException with WDSF_ATHLETE_NOT_FOUND when API returns 404", async () => {
      const axiosError = {
        response: {
          status: 404,
          data: { message: "Not found" },
        },
        message: "Request failed with status code 404",
      };
      mockHttpService.get.mockReturnValue(throwError(() => axiosError));

      await expect(service.getAthleteByMin("00000")).rejects.toMatchObject({
        response: { code: "WDSF_ATHLETE_NOT_FOUND" },
      });
    });

    it("throws HttpException with status 401 when API returns 401", async () => {
      const axiosError = {
        response: {
          status: 401,
          data: { error: "Unauthorized" },
        },
        message: "Request failed with status code 401",
      };
      mockHttpService.get.mockReturnValue(throwError(() => axiosError));

      await expect(service.getAthleteByMin("12345")).rejects.toMatchObject({
        status: 401,
      });
    });

    it("rethrows network error when no response object is present", async () => {
      const networkError = new Error("connect ECONNABORTED");
      mockHttpService.get.mockReturnValue(throwError(() => networkError));

      await expect(service.getAthleteByMin("12345")).rejects.toThrow(
        "connect ECONNABORTED",
      );
    });
  });

  describe("getAthleteByMin — v2 primary, v1 fallback", () => {
    const mockAthleteData = [
      {
        min: "66666",
        firstName: "Pierre",
        lastName: "Martin",
        birthDate: "1988-07-20",
        country: { name: "France" },
        status: "Active",
        memberBody: { name: "FFD" },
        ageGroup: "Adult",
        gender: "Male",
      },
    ];

    const axiosError404 = {
      response: { status: 404, data: { message: "Not found" } },
      message: "Request failed with status code 404",
    };

    /** Mocks ConfigService with the given variables (others undefined). */
    const useConfig = (vars: Record<string, string>) => {
      mockConfigService.get.mockImplementation((key: string) => vars[key]);
    };

    const BOTH = {
      WDSF_API_KEY: "my-api-key",
      WDSF_USERNAME: "user",
      WDSF_PASSWORD: "pass",
    };

    it("calls API v2 first when both v1 and v2 credentials are set", async () => {
      useConfig(BOTH);
      mockHttpService.get.mockReturnValueOnce(of({ data: mockAthleteData }));

      await service.getAthleteByMin("66666");

      expect(mockHttpService.get).toHaveBeenCalledTimes(1);
      expect(mockHttpService.get).toHaveBeenCalledWith(
        "https://api.wdsf.org/api/2/person?min=66666",
        expect.objectContaining({
          headers: expect.objectContaining({ "X-WDSF-API-KEY": "my-api-key" }),
        }),
      );
    });

    it("falls back to v1 Basic Auth when v2 returns 404", async () => {
      useConfig(BOTH);
      mockHttpService.get
        .mockReturnValueOnce(throwError(() => axiosError404))
        .mockReturnValueOnce(of({ data: mockAthleteData }));

      const result = await service.getAthleteByMin("66666");

      expect(result).toEqual(
        expect.objectContaining({
          firstName: "Pierre",
          lastName: "Martin",
          licenseNumber: "66666",
        }),
      );
      expect(mockHttpService.get).toHaveBeenCalledTimes(2);
      expect(mockHttpService.get).toHaveBeenLastCalledWith(
        "https://services.worlddancesport.org/api/1/person?min=66666",
        expect.objectContaining({
          headers: {
            Authorization: `Basic ${Buffer.from("user:pass").toString("base64")}`,
            Accept: "application/json",
          },
        }),
      );
    });

    it("uses custom WDSF_API_V1_URL for the fallback", async () => {
      useConfig({
        ...BOTH,
        WDSF_API_V1_URL: "https://sandbox.worlddancesport.org/api/1",
      });
      mockHttpService.get
        .mockReturnValueOnce(throwError(() => axiosError404))
        .mockReturnValueOnce(of({ data: mockAthleteData }));

      await service.getAthleteByMin("66666");

      expect(mockHttpService.get).toHaveBeenLastCalledWith(
        "https://sandbox.worlddancesport.org/api/1/person?min=66666",
        expect.any(Object),
      );
    });

    it("uses custom WDSF_API_V2_URL for the primary call", async () => {
      useConfig({ ...BOTH, WDSF_API_V2_URL: "https://sandbox.wdsf.org/api/2" });
      mockHttpService.get.mockReturnValueOnce(of({ data: mockAthleteData }));

      await service.getAthleteByMin("66666");

      expect(mockHttpService.get).toHaveBeenCalledWith(
        "https://sandbox.wdsf.org/api/2/person?min=66666",
        expect.any(Object),
      );
    });

    it("falls back to the default URLs when the URL variables are blank", async () => {
      useConfig({ ...BOTH, WDSF_API_V1_URL: "", WDSF_API_V2_URL: "  " });
      mockHttpService.get
        .mockReturnValueOnce(throwError(() => axiosError404))
        .mockReturnValueOnce(of({ data: mockAthleteData }));

      await service.getAthleteByMin("66666");

      expect(mockHttpService.get).toHaveBeenNthCalledWith(
        1,
        "https://api.wdsf.org/api/2/person?min=66666",
        expect.any(Object),
      );
      expect(mockHttpService.get).toHaveBeenNthCalledWith(
        2,
        "https://services.worlddancesport.org/api/1/person?min=66666",
        expect.any(Object),
      );
    });

    it("does not fall back when v2 fails with a non-404 status", async () => {
      useConfig(BOTH);
      mockHttpService.get.mockReturnValueOnce(
        throwError(() => ({
          response: { status: 500, data: { error: "boom" } },
          message: "Request failed with status code 500",
        })),
      );

      await expect(service.getAthleteByMin("66666")).rejects.toMatchObject({
        status: 500,
      });
      expect(mockHttpService.get).toHaveBeenCalledTimes(1);
    });

    it("does not fall back when only v2 is configured", async () => {
      useConfig({ WDSF_API_KEY: "my-api-key" });
      mockHttpService.get.mockReturnValueOnce(throwError(() => axiosError404));

      await expect(service.getAthleteByMin("66666")).rejects.toMatchObject({
        status: 404,
      });
      expect(mockHttpService.get).toHaveBeenCalledTimes(1);
    });

    it("uses v1 alone (no fallback) when only v1 is configured", async () => {
      useConfig({ WDSF_USERNAME: "user", WDSF_PASSWORD: "pass" });
      mockHttpService.get.mockReturnValueOnce(throwError(() => axiosError404));

      await expect(service.getAthleteByMin("66666")).rejects.toMatchObject({
        status: 404,
      });
      expect(mockHttpService.get).toHaveBeenCalledTimes(1);
      expect(mockHttpService.get).toHaveBeenCalledWith(
        "https://services.worlddancesport.org/api/1/person?min=66666",
        expect.any(Object),
      );
    });

    it.each([
      [
        "a 500",
        {
          response: { status: 500, data: { error: "Internal Server Error" } },
          message: "Request failed with status code 500",
          code: "ERR_BAD_RESPONSE",
        },
      ],
      [
        "a 401",
        {
          response: { status: 401, data: { error: "Unauthorized" } },
          message: "Request failed with status code 401",
        },
      ],
      [
        "string data",
        {
          response: { status: 502, data: "Bad Gateway" },
          message: "Request failed with status code 502",
        },
      ],
      [
        "a network error",
        Object.assign(new Error("connect ECONNREFUSED"), {
          code: "ECONNREFUSED",
        }),
      ],
      ["a non-Error object", { response: { status: 503, data: null } }],
    ])(
      "rethrows the original 404 when the v1 fallback fails with %s",
      async (_label, fallbackError) => {
        useConfig(BOTH);
        mockHttpService.get
          .mockReturnValueOnce(throwError(() => axiosError404))
          .mockReturnValueOnce(throwError(() => fallbackError));

        await expect(service.getAthleteByMin("66666")).rejects.toMatchObject({
          status: 404,
          response: { code: "WDSF_ATHLETE_NOT_FOUND" },
        });
        expect(mockHttpService.get).toHaveBeenCalledTimes(2);
      },
    );
  });
});
