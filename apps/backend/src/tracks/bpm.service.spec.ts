import { Test, TestingModule } from "@nestjs/testing";
import * as fs from "fs";
import { BpmService } from "./bpm.service";

// MOCKS
jest.mock("fs");
jest.mock("@ffmpeg-installer/ffmpeg", () => ({
  path: "/fake/ffmpeg",
}));

jest.mock("music-tempo", () => ({
  default: jest.fn().mockImplementation(() => ({
    tempo: "120.5",
  })),
}));

jest.mock("wav-decoder", () => ({
  default: {
    decode: jest.fn().mockResolvedValue({
      channelData: [["data"]],
    }),
  },
}));

// Mock fluent-ffmpeg
interface MockFfmpegInstance {
  inputFormat: jest.Mock;
  inputOptions: jest.Mock;
  setStartTime: jest.Mock;
  setDuration: jest.Mock;
  toFormat: jest.Mock;
  save: jest.Mock;
  on: jest.Mock;
  kill: jest.Mock;
  _endCallback?: () => void | Promise<void>;
  _errorCallback?: (err: Error) => void | Promise<void>;
}

const mockFfmpeg = jest.fn((): MockFfmpegInstance => {
  const instance: MockFfmpegInstance = {
    inputFormat: jest.fn().mockReturnThis(),
    inputOptions: jest.fn().mockReturnThis(),
    setStartTime: jest.fn().mockReturnThis(),
    setDuration: jest.fn().mockReturnThis(),
    toFormat: jest.fn().mockReturnThis(),
    save: jest.fn().mockReturnThis(),
    kill: jest.fn().mockReturnThis(),
    on: jest.fn().mockImplementation(function (
      this: MockFfmpegInstance,
      event: string,
      callback: (() => void | Promise<void>) | ((err: Error) => void),
    ) {
      if (event === "end") {
        this._endCallback = callback as () => void | Promise<void>;
      } else if (event === "error") {
        this._errorCallback = callback;
      }
      return this;
    }),
  };
  return instance;
});
(mockFfmpeg as jest.Mock & { setFfmpegPath: jest.Mock }).setFfmpegPath =
  jest.fn();

jest.mock("fluent-ffmpeg", () => mockFfmpeg);

describe("BpmService", () => {
  let service: BpmService;

  beforeEach(async () => {
    jest.clearAllMocks();

    const module: TestingModule = await Test.createTestingModule({
      providers: [BpmService],
    }).compile();

    service = module.get<BpmService>(BpmService);
  });

  describe("analyzeBpm", () => {
    it("should analyze BPM correctly from a file", async () => {
      (fs.readFileSync as jest.Mock).mockReturnValue(Buffer.from("mock"));
      (fs.existsSync as jest.Mock).mockReturnValue(true);
      (fs.unlinkSync as jest.Mock).mockReturnValue(undefined);

      const promise = service.analyzeBpm("test.mp3");

      // Wait a tick for async loaders
      await new Promise((resolve) => setTimeout(resolve, 0));

      // Find the ffmpeg instance and trigger 'end'
      const ffmpegInstance = mockFfmpeg.mock.results[0]
        .value as MockFfmpegInstance;
      await ffmpegInstance._endCallback?.();

      const result = await promise;
      expect(result).toBe(120.5);
      expect(fs.readFileSync).toHaveBeenCalled();
    });

    it("reads the input as MP3 from a local file only, whatever its content", async () => {
      (fs.existsSync as jest.Mock).mockReturnValue(false);

      const promise = service.analyzeBpm("upload.mp3");
      await new Promise((resolve) => setTimeout(resolve, 0));

      const ffmpegInstance = mockFfmpeg.mock.results[0]
        .value as MockFfmpegInstance;
      expect(ffmpegInstance.inputFormat).toHaveBeenCalledWith("mp3");
      expect(ffmpegInstance.inputOptions).toHaveBeenCalledWith([
        "-protocol_whitelist",
        "file",
      ]);
      void ffmpegInstance._errorCallback?.(new Error("stop"));
      await expect(promise).rejects.toThrow("stop");
    });

    it("should reject on ffmpeg error", async () => {
      (fs.existsSync as jest.Mock).mockReturnValue(true);

      const promise = service.analyzeBpm("test.mp3");

      // Wait a tick for async loaders
      await new Promise((resolve) => setTimeout(resolve, 0));

      const ffmpegInstance = mockFfmpeg.mock.results[0]
        .value as MockFfmpegInstance;
      void ffmpegInstance._errorCallback?.(new Error("ffmpeg failed"));

      await expect(promise).rejects.toThrow("ffmpeg failed");
    });

    it("should handle decoding errors", async () => {
      const WavDecoder = require("wav-decoder");
      jest
        .spyOn(WavDecoder.default, "decode")
        .mockRejectedValueOnce(new Error("decode failed"));

      (fs.readFileSync as jest.Mock).mockReturnValue(Buffer.from("mock"));
      (fs.existsSync as jest.Mock).mockReturnValue(true);

      const promise = service.analyzeBpm("test.mp3");

      // Wait a tick for async loaders
      await new Promise((resolve) => setTimeout(resolve, 0));

      const ffmpegInstance = mockFfmpeg.mock.results[0]
        .value as MockFfmpegInstance;
      await ffmpegInstance._endCallback?.();

      await expect(promise).rejects.toThrow("decode failed");
    });
  });

  describe("analyzeBpm when the temp cleanup throws", () => {
    afterEach(() => {
      (fs.unlinkSync as jest.Mock).mockReset();
    });

    it("still rejects with the ffmpeg error, and nothing escapes the handler", async () => {
      (fs.existsSync as jest.Mock).mockReturnValue(true);
      (fs.unlinkSync as jest.Mock).mockImplementation(() => {
        throw new Error("EBUSY: resource busy");
      });
      const promise = service.analyzeBpm("test.mp3");
      await new Promise((resolve) => setTimeout(resolve, 0));
      const command = mockFfmpeg.mock.results[0].value as MockFfmpegInstance;

      expect(() =>
        command._errorCallback?.(new Error("ffmpeg failed")),
      ).not.toThrow();
      await expect(promise).rejects.toThrow("ffmpeg failed");
    });

    it("still resolves the tempo after a successful analysis", async () => {
      (fs.readFileSync as jest.Mock).mockReturnValue(Buffer.from("mock"));
      (fs.existsSync as jest.Mock).mockReturnValue(true);
      (fs.unlinkSync as jest.Mock).mockImplementation(() => {
        throw new Error("EBUSY: resource busy");
      });
      const promise = service.analyzeBpm("test.mp3");
      await new Promise((resolve) => setTimeout(resolve, 0));
      const command = mockFfmpeg.mock.results[0].value as MockFfmpegInstance;

      await expect(command._endCallback?.()).resolves.toBeUndefined();
      await expect(promise).resolves.toBe(120.5);
    });

    it("still rejects with the decoding error", async () => {
      const WavDecoder = require("wav-decoder");
      jest
        .spyOn(WavDecoder.default, "decode")
        .mockRejectedValueOnce(new Error("decode failed"));
      (fs.readFileSync as jest.Mock).mockReturnValue(Buffer.from("mock"));
      (fs.existsSync as jest.Mock).mockReturnValue(true);
      (fs.unlinkSync as jest.Mock).mockImplementation(() => {
        throw new Error("EBUSY: resource busy");
      });
      const promise = service.analyzeBpm("test.mp3");
      await new Promise((resolve) => setTimeout(resolve, 0));
      const command = mockFfmpeg.mock.results[0].value as MockFfmpegInstance;

      await expect(command._endCallback?.()).resolves.toBeUndefined();
      await expect(promise).rejects.toThrow("decode failed");
    });
  });

  describe("analyzeBpm with a timeout", () => {
    afterEach(() => jest.useRealTimers());

    const started = async (): Promise<MockFfmpegInstance> => {
      // Let the async loaders run so the command is built.
      await jest.advanceTimersByTimeAsync(0);
      return mockFfmpeg.mock.results[0].value as MockFfmpegInstance;
    };

    it("kills ffmpeg with SIGKILL and rejects when the timeout fires", async () => {
      jest.useFakeTimers();
      (fs.existsSync as jest.Mock).mockReturnValue(true);
      const promise = service.analyzeBpm("test.mp3", { timeoutMs: 1_000 });
      const rejection = expect(promise).rejects.toThrow(
        "ffmpeg tempo analysis timed out after 1000ms",
      );
      const command = await started();

      await jest.advanceTimersByTimeAsync(999);
      expect(command.kill).not.toHaveBeenCalled();
      await jest.advanceTimersByTimeAsync(1);

      expect(command.kill).toHaveBeenCalledWith("SIGKILL");
      await rejection;
      expect(fs.unlinkSync).toHaveBeenCalledWith("test.temp.wav");
      // The "error" fluent-ffmpeg emits after the kill changes nothing.
      void command._errorCallback?.(
        new Error("ffmpeg was killed with signal SIGKILL"),
      );
      await expect(promise).rejects.toThrow("timed out");
    });

    it("does not kill ffmpeg once it has finished", async () => {
      jest.useFakeTimers();
      (fs.readFileSync as jest.Mock).mockReturnValue(Buffer.from("mock"));
      (fs.existsSync as jest.Mock).mockReturnValue(true);
      const promise = service.analyzeBpm("test.mp3", { timeoutMs: 1_000 });
      const command = await started();

      await command._endCallback?.();
      await expect(promise).resolves.toBe(120.5);
      await jest.advanceTimersByTimeAsync(5_000);
      expect(command.kill).not.toHaveBeenCalled();
    });

    it("does not kill ffmpeg after it failed on its own", async () => {
      jest.useFakeTimers();
      (fs.existsSync as jest.Mock).mockReturnValue(false);
      const promise = service.analyzeBpm("test.mp3", { timeoutMs: 1_000 });
      const command = await started();

      void command._errorCallback?.(new Error("ffmpeg failed"));
      await expect(promise).rejects.toThrow("ffmpeg failed");
      await jest.advanceTimersByTimeAsync(5_000);
      expect(command.kill).not.toHaveBeenCalled();
    });

    it("still rejects on timeout when the temp cleanup throws, and nothing escapes the timer", async () => {
      jest.useFakeTimers();
      (fs.existsSync as jest.Mock).mockReturnValue(true);
      (fs.unlinkSync as jest.Mock).mockImplementationOnce(() => {
        throw new Error("EBUSY: resource busy");
      });
      const promise = service.analyzeBpm("test.mp3", { timeoutMs: 1_000 });
      const rejection = expect(promise).rejects.toThrow(
        "timed out after 1000ms",
      );
      const command = await started();

      await expect(
        jest.advanceTimersByTimeAsync(1_000),
      ).resolves.toBeUndefined();
      await rejection;
      expect(command.kill).toHaveBeenCalledWith("SIGKILL");
      expect(fs.unlinkSync).toHaveBeenCalledWith("test.temp.wav");
    });

    it("still rejects on timeout when the kill itself throws", async () => {
      jest.useFakeTimers();
      (fs.existsSync as jest.Mock).mockReturnValue(false);
      const promise = service.analyzeBpm("test.mp3", { timeoutMs: 1_000 });
      const rejection = expect(promise).rejects.toThrow("timed out");
      const command = await started();
      command.kill.mockImplementationOnce(() => {
        throw new Error("ESRCH: no such process");
      });

      await expect(
        jest.advanceTimersByTimeAsync(1_000),
      ).resolves.toBeUndefined();
      await rejection;
    });

    it("arms no timer without the option (behaviour unchanged)", async () => {
      jest.useFakeTimers();
      const promise = service.analyzeBpm("test.mp3");
      const command = await started();
      expect(jest.getTimerCount()).toBe(0);
      void command._errorCallback?.(new Error("ffmpeg failed"));
      await expect(promise).rejects.toThrow("ffmpeg failed");
    });
  });
});
