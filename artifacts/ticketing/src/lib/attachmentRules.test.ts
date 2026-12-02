import { describe, expect, it } from "vitest";
import {
  getAttachmentMimeType,
  getAttachmentValidationFailure,
  isVideoCompressionError,
  MAX_ATTACHMENT_SIZE_BYTES,
  MAX_VIDEO_ATTACHMENT_SIZE_BYTES,
} from "./attachmentRules";

describe("attachment rules", () => {
  it("accepts supported MIME types and rejects unsupported active content", () => {
    expect(getAttachmentValidationFailure("application/pdf", 100)).toBeNull();
    expect(getAttachmentValidationFailure("text/plain; charset=utf-8", 100)).toBeNull();
    expect(getAttachmentValidationFailure("image/svg+xml", 100)).toBe("type");
    expect(getAttachmentValidationFailure("application/x-msdownload", 100)).toBe("type");
  });

  it("accepts files up to 20 MB and rejects larger files", () => {
    expect(getAttachmentValidationFailure("application/pdf", MAX_ATTACHMENT_SIZE_BYTES)).toBeNull();
    expect(getAttachmentValidationFailure("application/pdf", MAX_ATTACHMENT_SIZE_BYTES + 1)).toBe("size");
  });

  it("accepts common video types up to 50 MB and infers video MIME from filenames", () => {
    expect(getAttachmentMimeType("clip.mp4", "application/octet-stream")).toBe("video/mp4");
    expect(getAttachmentMimeType("clip.m4v", "video/x-m4v")).toBe("video/mp4");
    expect(getAttachmentValidationFailure("video/mp4", MAX_ATTACHMENT_SIZE_BYTES)).toBeNull();
    expect(getAttachmentValidationFailure("video/mp4", MAX_VIDEO_ATTACHMENT_SIZE_BYTES)).toBeNull();
    expect(getAttachmentValidationFailure("video/mp4", MAX_VIDEO_ATTACHMENT_SIZE_BYTES + 1)).toBe("size");
    expect(getAttachmentValidationFailure("video/mp4", MAX_ATTACHMENT_SIZE_BYTES + 1, MAX_ATTACHMENT_SIZE_BYTES))
      .toBe("size");
  });

  it("recognizes video processing errors returned by the API", () => {
    expect(isVideoCompressionError({ data: { error: "VIDEO_COMPRESSION_LIMIT" } })).toBe(true);
    expect(isVideoCompressionError(new Error("network error"))).toBe(false);
  });
});
