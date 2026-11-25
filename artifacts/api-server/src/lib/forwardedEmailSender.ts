import { decodeBodyText, parseHeaders, parseMimeMessage } from "./pecUtils";
import { normalizeSenderEmail } from "./emailClientAssociation";

const SENDER_HEADER = /^(?:from|da|mittente):\s*(.+)$/i;
const FORWARDED_METADATA_HEADERS = new Set([
  "to",
  "destinatario",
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

export interface ForwardedEmailDetails {
  senderEmail: string | null;
  recipientEmails: string[];
}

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

function extractEmails(raw: string | null | undefined): string[] {
  if (!raw) return [];
  const candidates = raw.match(/[A-Z0-9.!#$%&'*+/=?^_`{|}~-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi) ?? [];
  return [...new Set(candidates.map(normalizeSenderEmail).filter(Boolean))];
}

function detailsFromHeaderBlock(
  lines: string[],
  requireForwardedMetadata: boolean,
): ForwardedEmailDetails | null {
  const headerLines: string[] = [];
  for (const line of lines) {
    if (!line.trim()) break;
    if (/^[ \t]/.test(line) && headerLines.length > 0) {
      headerLines[headerLines.length - 1] += ` ${line.trim()}`;
      continue;
    }
    if (!/^[\w-]+:\s*/.test(line)) break;
    headerLines.push(line);
  }

  const senderValues = headerLines
    .map((line) => SENDER_HEADER.exec(line.trim())?.[1])
    .filter((sender): sender is string => Boolean(sender));
  const senders = new Set(senderValues.map(validatedSender).filter((sender): sender is string => sender != null));
  if (senders.size > 1) return null;

  if (requireForwardedMetadata) {
    const metadataHeaders = new Set(
      headerLines
        .map((line) => /^([\w-]+):\s*/.exec(line.trim())?.[1].toLowerCase())
        .filter((header): header is string => Boolean(header && FORWARDED_METADATA_HEADERS.has(header))),
    );
    if (metadataHeaders.size < 2) return null;
  }

  const recipientEmails = [...new Set(
    headerLines
      .filter((line) => /^(?:to|a|destinatario):\s*/i.test(line.trim()))
      .flatMap((line) => extractEmails(line.replace(/^[^:]+:\s*/, ""))),
  )];

  return {
    senderEmail: senders.size === 1 ? [...senders][0] : null,
    recipientEmails,
  };
}

export function extractSenderFromRawEmail(rawEmail: string): string | null {
  const separator = rawEmail.search(/\r?\n\r?\n/);
  if (separator < 0) return null;
  const headers = parseHeaders(rawEmail.slice(0, separator));
  return validatedSender(headers.from);
}

export function extractForwardedEmailDetails(text: string): ForwardedEmailDetails | null {
  const marker = /(?:^|\n)\s*(?:-{2,}\s*(?:forwarded message|original message|messaggio inoltrato|messaggio originale)\s*-{2,}|begin forwarded message:|inizio messaggio inoltrato:)\s*(?:\r?\n)/ig;
  const match = marker.exec(text);
  if (match) {
    const lines = text.slice(marker.lastIndex).split(/\r?\n/);
    while (lines[0]?.trim() === "") lines.shift();
    // A forwarding separator is enough to identify an attempted forward even
    // when the mail client omitted or reformatted its embedded headers.
    return detailsFromHeaderBlock(lines, false) ?? { senderEmail: null, recipientEmails: [] };
  }

  const lines = text.split(/\r?\n/);
  const candidates = new Map<string, ForwardedEmailDetails>();
  for (let index = 0; index < lines.length; index += 1) {
    if (!SENDER_HEADER.test(lines[index].trim())) continue;
    const details = detailsFromHeaderBlock(lines.slice(index), true);
    if (!details?.senderEmail) continue;
    const key = `${details.senderEmail}|${details.recipientEmails.join(",")}`;
    candidates.set(key, details);
  }
  return candidates.size === 1 ? [...candidates.values()][0] : null;
}

export function extractForwardedSender(text: string): string | null {
  return extractForwardedEmailDetails(text)?.senderEmail ?? null;
}

function detailsFromRawEmail(rawEmail: string): ForwardedEmailDetails | null {
  const separator = rawEmail.search(/\r?\n\r?\n/);
  if (separator < 0) return null;
  const headers = parseHeaders(rawEmail.slice(0, separator));
  const senderEmail = validatedSender(headers.from);
  const recipientEmails = extractEmails(headers.to);
  return senderEmail || recipientEmails.length
    ? { senderEmail, recipientEmails }
    : null;
}

export function extractSenderFromEmbeddedEmail(rawMime: string): string | null {
  return extractForwardedDetailsFromEmbeddedEmail(rawMime)?.senderEmail ?? null;
}

export function extractForwardedDetailsFromEmbeddedEmail(rawMime: string): ForwardedEmailDetails | null {
  if (!rawMime) return null;
  const { rawAttachments } = parseMimeMessage(rawMime);
  for (const attachment of rawAttachments) {
    if (attachment.mimeType !== "message/rfc822" && !attachment.filename.toLowerCase().endsWith(".eml")) continue;
    const details = detailsFromRawEmail(decodeBodyText(attachment.rawBody, attachment.encoding));
    if (details) return details;
  }
  return null;
}

export function extractSenderFromProviderAttachments(attachments: any[]): string | null {
  return extractForwardedDetailsFromProviderAttachments(attachments)?.senderEmail ?? null;
}

export function extractForwardedDetailsFromProviderAttachments(attachments: any[]): ForwardedEmailDetails | null {
  for (const attachment of attachments) {
    const filename = String(attachment?.filename || attachment?.name || attachment?.FileName || "").toLowerCase();
    const mimeType = String(attachment?.content_type || attachment?.ContentType || attachment?.type || "").toLowerCase();
    if (!filename.endsWith(".eml") && mimeType !== "message/rfc822") continue;
    const content = attachment?.content || attachment?.data || attachment?.Content || "";
    if (typeof content !== "string" || !content) continue;
    const details = detailsFromRawEmail(Buffer.from(content.replace(/\s/g, ""), "base64").toString("utf8"));
    if (details) return details;
  }
  return null;
}
