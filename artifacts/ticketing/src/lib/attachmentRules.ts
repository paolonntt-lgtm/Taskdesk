export const VIDEO_ATTACHMENT_TYPES = [
  "video/mp4",
  "video/quicktime",
  "video/webm",
  "video/3gpp",
] as const;

export const ALLOWED_ATTACHMENT_TYPES = [
  "image/jpeg",
  "image/png",
  "image/gif",
  "image/webp",
  "application/pdf",
  "application/msword",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "application/vnd.ms-excel",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  "application/vnd.ms-powerpoint",
  "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  "application/vnd.oasis.opendocument.text",
  "application/vnd.oasis.opendocument.spreadsheet",
  "application/vnd.oasis.opendocument.presentation",
  "text/plain",
  "text/csv",
  "application/zip",
  "application/x-zip-compressed",
  "application/gzip",
  "application/x-tar",
  "application/x-7z-compressed",
  "application/x-rar-compressed",
  "application/octet-stream",
  ...VIDEO_ATTACHMENT_TYPES,
] as const;

export const MAX_ATTACHMENT_SIZE_BYTES = 20 * 1024 * 1024;
export const MAX_VIDEO_ATTACHMENT_SIZE_BYTES = 50 * 1024 * 1024;

const VIDEO_MIME_BY_EXTENSION: Record<string, string> = {
  mp4: "video/mp4",
  m4v: "video/mp4",
  mov: "video/quicktime",
  webm: "video/webm",
  "3gp": "video/3gpp",
};

export function getAttachmentMimeType(fileName: string, mimeType?: string | null): string {
  const normalizedMimeType = mimeType?.split(";")[0].trim().toLowerCase();
  if (normalizedMimeType === "video/x-m4v") return "video/mp4";
  if (normalizedMimeType && normalizedMimeType !== "application/octet-stream") {
    return normalizedMimeType;
  }
  const extension = fileName.split(".").pop()?.toLowerCase() ?? "";
  return VIDEO_MIME_BY_EXTENSION[extension] ?? normalizedMimeType ?? "application/octet-stream";
}

export function getMaxAttachmentSizeBytes(mimeType: string): number {
  const normalizedMimeType = mimeType.split(";")[0].trim().toLowerCase();
  return VIDEO_ATTACHMENT_TYPES.includes(
    (normalizedMimeType === "video/x-m4v" ? "video/mp4" : normalizedMimeType) as typeof VIDEO_ATTACHMENT_TYPES[number],
  )
    ? MAX_VIDEO_ATTACHMENT_SIZE_BYTES
    : MAX_ATTACHMENT_SIZE_BYTES;
}

export function isVideoCompressionError(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const value = error as {
    message?: unknown;
    error?: unknown;
    data?: { error?: unknown; message?: unknown };
  };
  return [value.message, value.error, value.data?.error, value.data?.message].some((entry) =>
    typeof entry === "string" &&
    (entry.includes("VIDEO_COMPRESSION_LIMIT") || entry.includes("VIDEO_PROCESSING_FAILED"))
  );
}

export function getAttachmentValidationFailure(
  mimeType: string | null | undefined,
  size: number | null | undefined,
  maxSizeOverride?: number,
): "type" | "size" | null {
  const suppliedMimeType = (mimeType || "application/octet-stream")
    .split(";")[0]
    .trim()
    .toLowerCase();
  const normalizedMimeType = suppliedMimeType === "video/x-m4v" ? "video/mp4" : suppliedMimeType;

  if (!ALLOWED_ATTACHMENT_TYPES.includes(normalizedMimeType as typeof ALLOWED_ATTACHMENT_TYPES[number])) {
    return "type";
  }
  if (size != null && size > (maxSizeOverride ?? getMaxAttachmentSizeBytes(normalizedMimeType))) {
    return "size";
  }
  return null;
}
