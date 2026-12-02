import { execFileSync } from "node:child_process";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { MAX_COMPRESSED_VIDEO_SIZE_BYTES } from "./allowedMimeTypes";
import { compressTicketVideo } from "./videoCompression";

const temporaryDirectories: string[] = [];

async function createSampleVideo(): Promise<Buffer> {
  const directory = await mkdtemp(join(tmpdir(), "taskdesk-video-test-"));
  temporaryDirectories.push(directory);
  const path = join(directory, "source.mp4");
  execFileSync("ffmpeg", [
    "-hide_banner",
    "-loglevel", "error",
    "-f", "lavfi",
    "-i", "testsrc2=size=1920x1080:rate=30",
    "-f", "lavfi",
    "-i", "sine=frequency=1000:sample_rate=44100",
    "-t", "3",
    "-c:v", "libx264",
    "-preset", "ultrafast",
    "-crf", "20",
    "-c:a", "aac",
    "-movflags", "+faststart",
    path,
  ], { timeout: 60_000, maxBuffer: 2 * 1024 * 1024 });
  return readFile(path);
}

afterEach(async () => {
  await Promise.all(temporaryDirectories.splice(0).map((directory) =>
    rm(directory, { recursive: true, force: true })
  ));
});

describe("compressTicketVideo", () => {
  it("reduces an MP4 to a 720p-compatible copy within the attachment budget", async () => {
    const source = await createSampleVideo();
    const result = await compressTicketVideo(source, "video/mp4");

    expect(result.mimeType).toBe("video/mp4");
    expect(result.extension).toBe(".mp4");
    expect(result.buffer.length).toBeLessThan(source.length);
    expect(result.buffer.length).toBeLessThanOrEqual(MAX_COMPRESSED_VIDEO_SIZE_BYTES);
    expect(source.length).toBeGreaterThan(0);
  });

  it("rejects video MIME types that do not have a supported output format", async () => {
    await expect(compressTicketVideo(Buffer.from("not a video"), "video/x-unknown"))
      .rejects.toThrow("Unsupported video format");
  });
});
