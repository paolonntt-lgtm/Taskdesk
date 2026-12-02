import AsyncStorage from "@react-native-async-storage/async-storage";

export interface PendingTicketAttachment {
  name: string;
  uri: string;
  size: number | null;
  mimeType: string;
}

export interface RegisteredTicketAttachment {
  fileName: string;
  fileSize: number;
}

interface ProcessPendingTicketAttachmentsOptions {
  attachments: PendingTicketAttachment[];
  registeredAttachments: RegisteredTicketAttachment[];
  upload: (attachment: PendingTicketAttachment) => Promise<void>;
  persistRemaining: (attachments: PendingTicketAttachment[]) => Promise<void>;
  onRemainingChange?: (attachments: PendingTicketAttachment[]) => void;
}

export const MAX_TICKET_ATTACHMENT_SIZE = 20 * 1024 * 1024;
export const MAX_VIDEO_TICKET_ATTACHMENT_SIZE = 50 * 1024 * 1024;

const FILE_MIME_BY_EXTENSION: Record<string, string> = {
  jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", gif: "image/gif", webp: "image/webp",
  mp4: "video/mp4", m4v: "video/mp4", mov: "video/quicktime", webm: "video/webm", "3gp": "video/3gpp",
  pdf: "application/pdf", doc: "application/msword",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  xls: "application/vnd.ms-excel",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  ppt: "application/vnd.ms-powerpoint",
  pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  odt: "application/vnd.oasis.opendocument.text",
  ods: "application/vnd.oasis.opendocument.spreadsheet",
  odp: "application/vnd.oasis.opendocument.presentation",
  txt: "text/plain", csv: "text/csv", zip: "application/zip", gz: "application/gzip",
  tar: "application/x-tar", "7z": "application/x-7z-compressed", rar: "application/x-rar-compressed",
};

const ALLOWED_ATTACHMENT_MIME_TYPES = new Set([
  "image/jpeg", "image/png", "image/gif", "image/webp", "application/pdf",
  "video/mp4", "video/quicktime", "video/webm", "video/3gpp",
  "application/msword", "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "application/vnd.ms-excel", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  "application/vnd.ms-powerpoint", "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  "application/vnd.oasis.opendocument.text", "application/vnd.oasis.opendocument.spreadsheet",
  "application/vnd.oasis.opendocument.presentation", "text/plain", "text/csv",
  "application/zip", "application/x-zip-compressed", "application/gzip", "application/x-tar",
  "application/x-7z-compressed", "application/x-rar-compressed", "application/octet-stream",
]);

export function getTicketAttachmentMimeType(name: string, mimeType?: string | null): string {
  const extension = name.split(".").pop()?.toLowerCase() ?? "";
  const normalizedMimeType = mimeType?.split(";")[0].trim().toLowerCase();
  if (normalizedMimeType === "video/x-m4v") return "video/mp4";
  if (normalizedMimeType && normalizedMimeType !== "application/octet-stream") return normalizedMimeType;
  return FILE_MIME_BY_EXTENSION[extension] || normalizedMimeType || "application/octet-stream";
}

export function isAllowedTicketAttachmentMimeType(mimeType: string): boolean {
  return ALLOWED_ATTACHMENT_MIME_TYPES.has(mimeType.split(";")[0].trim().toLowerCase());
}

export function getMaxTicketAttachmentSize(mimeType: string): number {
  return mimeType.split(";")[0].trim().toLowerCase().startsWith("video/")
    ? MAX_VIDEO_TICKET_ATTACHMENT_SIZE
    : MAX_TICKET_ATTACHMENT_SIZE;
}

export function isTicketVideoCompressionError(error: unknown): boolean {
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

const storageKey = (ticketId: number | string) =>
  `pending-ticket-attachments:${ticketId}`;

export async function getPendingTicketAttachments(
  ticketId: number | string,
): Promise<PendingTicketAttachment[]> {
  const raw = await AsyncStorage.getItem(storageKey(ticketId));
  if (!raw) return [];

  const parsed: unknown = JSON.parse(raw);
  if (
    !Array.isArray(parsed) ||
    !parsed.every((item) =>
      item &&
      typeof item.name === "string" &&
      typeof item.uri === "string" &&
      (item.size === null || typeof item.size === "number") &&
      typeof item.mimeType === "string"
    )
  ) {
    throw new Error("Invalid pending ticket attachment data");
  }

  return parsed as PendingTicketAttachment[];
}

export async function savePendingTicketAttachments(
  ticketId: number | string,
  attachments: PendingTicketAttachment[],
): Promise<void> {
  const key = storageKey(ticketId);
  if (attachments.length === 0) {
    await AsyncStorage.removeItem(key);
    return;
  }
  await AsyncStorage.setItem(key, JSON.stringify(attachments));
}

export async function replacePendingTicketAttachment(
  ticketId: number | string,
  index: number,
  replacement: PendingTicketAttachment,
): Promise<PendingTicketAttachment[]> {
  const attachments = await getPendingTicketAttachments(ticketId);
  if (index < 0 || index >= attachments.length) {
    throw new Error("Pending attachment no longer exists");
  }

  const updated = attachments.map((attachment, currentIndex) =>
    currentIndex === index ? replacement : attachment
  );
  await savePendingTicketAttachments(ticketId, updated);
  return updated;
}

export function isSamePendingAttachment(
  first: Pick<PendingTicketAttachment, "name" | "size">,
  second: Pick<PendingTicketAttachment, "name" | "size">,
): boolean {
  return first.name === second.name &&
    (first.size == null || second.size == null || first.size === second.size);
}

export async function processPendingTicketAttachments({
  attachments,
  registeredAttachments,
  upload,
  persistRemaining,
  onRemainingChange,
}: ProcessPendingTicketAttachmentsOptions): Promise<PendingTicketAttachment[]> {
  let remaining = [...attachments];
  const unclaimedRegistered = [...registeredAttachments];

  for (const attachment of attachments) {
    const registeredIndex = unclaimedRegistered.findIndex((registered) =>
      isSamePendingAttachment(
        { name: registered.fileName, size: registered.fileSize },
        attachment,
      )
    );

    if (registeredIndex >= 0) {
      // A server record may exist even when its response was lost. Consume only
      // one matching record so same-named, same-sized files are not dropped.
      unclaimedRegistered.splice(registeredIndex, 1);
    } else {
      await upload(attachment);
    }

    const pendingIndex = remaining.indexOf(attachment);
    if (pendingIndex < 0) {
      throw new Error("Pending attachment no longer exists");
    }
    remaining = remaining.filter((_, index) => index !== pendingIndex);
    await persistRemaining(remaining);
    onRemainingChange?.([...remaining]);
  }

  return remaining;
}
