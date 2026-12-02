import { execFile } from "node:child_process";
import { mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import {
  isVideoAttachmentMimeType,
  MAX_COMPRESSED_VIDEO_SIZE_BYTES,
} from "./allowedMimeTypes";

const execFileAsync = promisify(execFile);

const VIDEO_FORMATS: Record<string, {
  extension: string;
  videoCodec: string;
  audioCodec: string;
  codecOptions: string[];
  outputOptions: string[];
}> = {
  "video/mp4": {
    extension: ".mp4",
    videoCodec: "libx264",
    audioCodec: "aac",
    codecOptions: ["-preset", "veryfast", "-pix_fmt", "yuv420p"],
    outputOptions: ["-movflags", "+faststart"],
  },
  "video/quicktime": {
    extension: ".mov",
    videoCodec: "libx264",
    audioCodec: "aac",
    codecOptions: ["-preset", "veryfast", "-pix_fmt", "yuv420p"],
    outputOptions: ["-movflags", "+faststart"],
  },
  "video/webm": {
    extension: ".webm",
    videoCodec: "libvpx-vp9",
    audioCodec: "libopus",
    codecOptions: ["-deadline", "realtime", "-cpu-used", "5"],
    outputOptions: [],
  },
  "video/3gpp": {
    extension: ".3gp",
    videoCodec: "libx264",
    audioCodec: "aac",
    codecOptions: ["-preset", "veryfast", "-pix_fmt", "yuv420p"],
    outputOptions: [],
  },
};

const MAX_TRANSCODE_TIME_MS = 180_000;
const AUDIO_BITRATE_BITS_PER_SECOND = 96_000;
const MIN_VIDEO_BITRATE_BITS_PER_SECOND = 64_000;

export class TicketVideoCompressionError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "TicketVideoCompressionError";
  }
}

async function readDurationSeconds(inputPath: string): Promise<number> {
  const { stdout } = await execFileAsync("ffprobe", [
    "-v", "error",
    "-protocol_whitelist", "file,pipe",
    "-show_entries", "format=duration",
    "-of", "default=noprint_wrappers=1:nokey=1",
    inputPath,
  ], {
    timeout: MAX_TRANSCODE_TIME_MS,
    maxBuffer: 1024 * 1024,
  });
  const duration = Number(stdout.trim());
  if (!Number.isFinite(duration) || duration <= 0) {
    throw new TicketVideoCompressionError("Could not determine the video duration.");
  }
  return duration;
}

async function encodeVideo(
  inputPath: string,
  outputPath: string,
  format: typeof VIDEO_FORMATS[string],
  videoBitrate: number,
): Promise<void> {
  const audioBitrate = Math.min(
    AUDIO_BITRATE_BITS_PER_SECOND,
    Math.max(32_000, Math.floor(videoBitrate * 0.15)),
  );
  await execFileAsync("ffmpeg", [
    "-hide_banner",
    "-loglevel", "error",
    "-nostdin",
    "-protocol_whitelist", "file,pipe",
    "-y",
    "-i", inputPath,
    "-map", "0:v:0",
    "-map", "0:a?",
    "-sn",
    "-dn",
    "-vf", "scale=1280:720:force_original_aspect_ratio=decrease:force_divisible_by=2",
    "-c:v", format.videoCodec,
    ...format.codecOptions,
    "-b:v", String(videoBitrate),
    "-maxrate", String(videoBitrate),
    "-bufsize", String(videoBitrate * 2),
    "-c:a", format.audioCodec,
    "-b:a", String(audioBitrate),
    "-threads", "2",
    ...format.outputOptions,
    outputPath,
  ], {
    timeout: MAX_TRANSCODE_TIME_MS,
    maxBuffer: 2 * 1024 * 1024,
  });
}

/**
 * Re-encodes a ticket video to a maximum 720p copy under the existing 20 MB
 * stored-attachment budget. The input Buffer is never mutated.
 */
export async function compressTicketVideo(
  input: Buffer,
  mimeType: string,
): Promise<{ buffer: Buffer; mimeType: string; extension: string }> {
  const normalizedMimeType = mimeType.split(";")[0].trim().toLowerCase();
  const format = VIDEO_FORMATS[normalizedMimeType];
  if (!isVideoAttachmentMimeType(normalizedMimeType) || !format) {
    throw new TicketVideoCompressionError("Unsupported video format.");
  }

  const workDir = await mkdtemp(join(tmpdir(), "taskdesk-ticket-video-"));
  const inputPath = join(workDir, `source${format.extension}`);
  const outputPath = join(workDir, `compressed${format.extension}`);

  try {
    await writeFile(inputPath, input);
    const durationSeconds = await readDurationSeconds(inputPath);
    const targetTotalBitrate = Math.floor(
      (MAX_COMPRESSED_VIDEO_SIZE_BYTES * 8 * 0.88) / durationSeconds,
    );
    const audioBitrate = Math.min(
      AUDIO_BITRATE_BITS_PER_SECOND,
      Math.max(32_000, Math.floor(targetTotalBitrate * 0.15)),
    );
    let videoBitrate = targetTotalBitrate - audioBitrate;

    if (videoBitrate < MIN_VIDEO_BITRATE_BITS_PER_SECOND) {
      throw new TicketVideoCompressionError("The video is too long to fit the attachment size limit.");
    }

    for (let attempt = 0; attempt < 3; attempt += 1) {
      await encodeVideo(inputPath, outputPath, format, videoBitrate);
      const outputSize = (await stat(outputPath)).size;
      if (outputSize <= MAX_COMPRESSED_VIDEO_SIZE_BYTES) {
        return {
          buffer: await readFile(outputPath),
          mimeType: normalizedMimeType,
          extension: format.extension,
        };
      }
      videoBitrate = Math.max(
        MIN_VIDEO_BITRATE_BITS_PER_SECOND,
        Math.floor(videoBitrate * (MAX_COMPRESSED_VIDEO_SIZE_BYTES / outputSize) * 0.85),
      );
    }

    throw new TicketVideoCompressionError("The video could not be compressed under the attachment size limit.");
  } catch (error) {
    if (error instanceof TicketVideoCompressionError) throw error;
    throw new TicketVideoCompressionError("The video could not be processed.");
  } finally {
    await rm(workDir, { recursive: true, force: true });
  }
}
