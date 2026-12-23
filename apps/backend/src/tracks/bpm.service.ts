/* eslint-disable @typescript-eslint/no-require-imports, @typescript-eslint/require-await */
import { Injectable, Logger } from "@nestjs/common";
import * as fs from "fs";
import { getErrorMessage } from "../utils/error.utils";

interface WavDecoderModule {
  decode(buffer: Buffer): Promise<{ channelData: Float32Array[] }>;
  default?: {
    decode(buffer: Buffer): Promise<{ channelData: Float32Array[] }>;
  };
}

interface MusicTempoInstance {
  tempo: string;
}

type MusicTempoConstructor = new (data: Float32Array) => MusicTempoInstance;

interface MusicTempoModule {
  default?: MusicTempoConstructor;
  new (data: Float32Array): MusicTempoInstance;
}

interface FfmpegCommand {
  inputFormat(format: string): this;
  inputOptions(options: string[]): this;
  setStartTime(time: number): this;
  setDuration(duration: number): this;
  toFormat(format: string): this;
  save(path: string): this;
  on(event: "end", callback: () => void | Promise<void>): this;
  on(event: "error", callback: (err: unknown) => void): this;
  kill(signal: string): this;
}

export interface AnalyzeBpmOptions {
  /**
   * Kills ffmpeg (SIGKILL) and rejects when the conversion runs longer than
   * this. Without it the analysis waits for ffmpeg as before.
   */
  timeoutMs?: number;
}

interface FfmpegStatic {
  (input: string): FfmpegCommand;
  setFfmpegPath(path: string): void;
}

@Injectable()
export class BpmService {
  private readonly logger = new Logger(BpmService.name);

  protected async loadMusicTempo(): Promise<MusicTempoModule> {
    return require("music-tempo") as MusicTempoModule;
  }

  protected async loadWavDecoder(): Promise<WavDecoderModule> {
    return require("wav-decoder") as WavDecoderModule;
  }

  /**
   * Analyzes the BPM of an MP3 file (read as MP3 whatever its content)
   */
  async analyzeBpm(
    filePath: string,
    options: AnalyzeBpmOptions = {},
  ): Promise<number> {
    const MusicTempo = await this.loadMusicTempo();
    const WavDecoder = await this.loadWavDecoder();

    // Use dynamic import/require for ffmpeg to avoid issues if not installed
    const ffmpeg = require("fluent-ffmpeg") as FfmpegStatic;
    // Prefer a system ffmpeg (FFMPEG_PATH, e.g. /usr/bin/ffmpeg in the Alpine
    // container) — the @ffmpeg-installer binary is glibc-linked and does NOT
    // run on Alpine/musl. Fall back to the installer package for local dev
    // (macOS/glibc), where a system ffmpeg may be absent.
    const ffmpegPath =
      process.env.FFMPEG_PATH ||
      (require("@ffmpeg-installer/ffmpeg") as { path: string }).path;
    ffmpeg.setFfmpegPath(ffmpegPath);

    const tempWav = filePath.replace(/\.[^.]+$/, ".temp.wav");
    // Best-effort, after the promise is settled: a failing cleanup must
    // neither keep the caller waiting nor throw inside an ffmpeg handler or
    // the kill timer.
    const removeTempWav = () => {
      try {
        if (fs.existsSync(tempWav)) {
          fs.unlinkSync(tempWav);
        }
      } catch (err) {
        this.logger.warn(
          `Could not remove ${tempWav}: ${getErrorMessage(err)}`,
        );
      }
    };

    return new Promise((resolve, reject) => {
      let settled = false;
      let timer: NodeJS.Timeout | undefined;
      // Exactly once: a killed ffmpeg still emits "error" afterwards.
      const settle = (finish: () => void) => {
        if (settled) return;
        settled = true;
        if (timer) clearTimeout(timer);
        finish();
      };

      // The only caller analyses uploaded MP3s (validated by their magic
      // bytes): force the demuxer instead of letting ffmpeg sniff the content
      // (HLS playlists, concat lists…), and allow local files only.
      const command = ffmpeg(filePath)
        .inputFormat("mp3")
        .inputOptions(["-protocol_whitelist", "file"])
        .setStartTime(10)
        .setDuration(15)
        .toFormat("wav")
        .save(tempWav)
        .on("end", async () => {
          // ffmpeg is done: the timeout no longer applies to the decoding.
          if (timer) clearTimeout(timer);
          if (settled) return;
          try {
            const buffer = fs.readFileSync(tempWav);
            const decoder = WavDecoder.default ?? WavDecoder;
            const audioData = await decoder.decode(buffer);
            const MT = MusicTempo.default ?? MusicTempo;
            const tempo = new MT(audioData.channelData[0]);

            settle(() => resolve(parseFloat(tempo.tempo)));
          } catch (err) {
            settle(() =>
              reject(err instanceof Error ? err : new Error(String(err))),
            );
          }
          removeTempWav();
        })
        .on("error", (err: unknown) => {
          const errorMessage = getErrorMessage(err);
          settle(() => reject(new Error(errorMessage)));
          removeTempWav();
        });

      const { timeoutMs } = options;
      if (timeoutMs !== undefined) {
        // settle() clears this timer: it only fires while ffmpeg still runs.
        timer = setTimeout(() => {
          settle(() =>
            reject(
              new Error(`ffmpeg tempo analysis timed out after ${timeoutMs}ms`),
            ),
          );
          // Stop the process, not just the wait: an orphan ffmpeg keeps its
          // memory and CPU on a small replica.
          try {
            command.kill("SIGKILL");
          } catch (err) {
            this.logger.warn(`Could not kill ffmpeg: ${getErrorMessage(err)}`);
          }
          removeTempWav();
        }, timeoutMs);
      }
    });
  }
}
