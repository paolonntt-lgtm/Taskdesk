import { decodeBodyText, parseHeaders, parseMimeMessage } from "./pecUtils";
import { normalizeSenderEmail } from "./emailClientAssociation";

const SENDER_HEADER = /^(?:from|da|mittente):\s*(.+)$/i;
const FORWARDED_METADATA_HEADERS = new Set([
  "to",
  "sent",
  "date",
  "subject",
  "cc",
  "bcc",
  "reply-to",
  "a",
  "inviato",
  "data",
  "oggetto",
  "copia",
  "rispondi-a",
]);

function validatedSender(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  const namedAddress = /^(.+?)\s*<([^>]+)>\s*$/.exec(trimmed);
  if (namedAddress) return normalizeSenderEmail(namedAddress[2]);

  const emailCandidates = trimmed.match(/[A-Z0-9.!#$%&'*+/=?^_`{|}~-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi) ?? [];
  const senders = new Set(emailCandidates.map(normalizeSenderEmail).filter(Boolean));
  if (senders.size === 1) return [...senders][0];
  return normalizeSenderEmail(trimmed);
}

export function extractSenderFromRawEmail(rawEmail: string): string | null {
  const separator = rawEmail.search(/\r?\n\r?\n/);
  if (separator < 0) return null;
  const headers = parseHeaders(rawEmail.slice(0, separator));
  return validatedSender(headers.from);
}

function senderFromHeaderBlock(lines: string[], requireForwardedMetadata: boolean): string | null {
  const headerLines: string[] = [];
  for (const line of lines) {
    if (!line.trim()) break;
    if (!/^[\w-]+:\s*/.test(line)) break;
    headerLines.push(line);
  }

  const senders = new Set(
    headerLines
      .map((line) => SENDER_HEADER.exec(line.trim())?.[1])
      .filter((sender): sender is string => Boolean(sender))
      .map(validatedSender)
      .filter((sender): sender is string => sender != null),
  );
  if (senders.size !== 1) return null;

  if (requireForwardedMetadata) {
    const metadataHeaders = new Set(
      headerLines
        .map((line) => /^([\w-]+):\s*/.exec(line.trim())?.[1].toLowerCase())
        .filter((header): header is string => Boolean(header && FORWARDED_METADATA_HEADERS.has(header))),
    );
    // Without a recognized forwarding separator, require at least two more
    // standard headers so an arbitrary "From:" line in message text is ignored.
    if (metadataHeaders.size < 2) return null;
  }

  return [...senders][0];
}

export function extractForwardedSender(text: string): string | null {
  const marker = /(?:^|\n)\s*(?:-{2,}\s*(?:forwarded message|original message|messaggio inoltrato|messaggio originale)\s*-{2,}|begin forwarded message:|inizio messaggio inoltrato:)\s*(?:\r?\n)/ig;
  const match = marker.exec(text);
  if (!match) {
    const lines = text.split(/\r?\n/);
    const senders = new Set<string>();
    for (let index = 0; index < lines.length; index += 1) {
      if (!SENDER_HEADER.test(lines[index].trim())) continue;
      const sender = senderFromHeaderBlock(lines.slice(index), true);
      if (sender) senders.add(sender);
    }
    return senders.size === 1 ? [...senders][0] : null;
  }

  const lines = text.slice(marker.lastIndex).split(/\r?\n/);
  while (lines[0]?.trim() === "") lines.shift();

  // Forwarded headers vary by mail client and locale; keep scanning only the
  // contiguous header block so a From line in the forwarded body is ignored.
  return senderFromHeaderBlock(lines, false);
}

export function extractSenderFromEmbeddedEmail(rawMime: string): string | null {
  if (!rawMime) return null;
  const { rawAttachments } = parseMimeMessage(rawMime);
  for (const attachment of rawAttachments) {
    if (attachment.mimeType !== "message/rfc822" && !attachment.filename.toLowerCase().endsWith(".eml")) continue;
    const sender = extractSenderFromRawEmail(decodeBodyText(attachment.rawBody, attachment.encoding));
    if (sender) return sender;
  }
  return null;
}

export function extractSenderFromProviderAttachments(attachments: any[]): string | null {
  for (const attachment of attachments) {
    const filename = String(attachment?.filename || attachment?.name || attachment?.FileName || "").toLowerCase();
    const mimeType = String(attachment?.content_type || attachment?.ContentType || attachment?.type || "").toLowerCase();
    if (!filename.endsWith(".eml") && mimeType !== "message/rfc822") continue;
    const content = attachment?.content || attachment?.data || attachment?.Content || "";
    if (typeof content !== "string" || !content) continue;
    const sender = extractSenderFromRawEmail(Buffer.from(content.replace(/\s/g, ""), "base64").toString("utf8"));
    if (sender) return sender;
  }
  return null;
}
