export interface EmailBodySections {
  metadata: string;
  message: string;
  signature: string;
  details: string;
}

export interface QuotedEmail {
  header: string;
  body: string;
}

export interface EmailThreadDetails {
  signatureAndFooter: string;
  quotedEmails: QuotedEmail[];
}

export interface EmailHeaderDetails {
  from: string;
  to: string;
  date: string;
  subject: string;
}

const QUOTED_EMAIL_HEADER =
  /^(?:da|from):\s*.+|il .+ ha scritto:\s*|on .+ wrote:\s*|--+\s*(?:messaggio originale|original message)\s*--+$/i;

const SIGN_OFF_PATTERN =
  /(?:cordiali saluti|saluti cordiali|distinti saluti|un cordiale saluto|un saluto|cordialmente|a presto|best regards|kind regards|regards|thank you|thanks)[.,!?]?\s*$/i;

const SIGNATURE_MARKER_PATTERN =
  /(?:\b(?:tel|telefono|cell|mobile|phone|fax)\b\s*[:.]?\s*\+?\d|(?:\+?\d(?:[\s()./-]*\d){7,})|[\w.+-]+@[\w.-]+\.[a-z]{2,}|\b(?:privacy|riservatezza|confidentiality|confidential|informativa sulla privacy)\b)/i;

const SIGNATURE_ROLE_LINE_PATTERN =
  /^\s*(?:(?:[\p{L}'’.-]+\s+){0,3})(?:consulente del lavoro|avvocato|commercialista|notaio|operations manager|manager|director|partner|accountant)\s*$/imu;

const MOBILE_SIGNATURE_PATTERN =
  /^\s*(?:sent from my (?:iphone|ipad|android|phone|mobile device)|inviato dal mio (?:iphone|ipad|android|telefono|dispositivo mobile))\s*[.!]?\s*$/i;

const LEGAL_FOOTER_START_PATTERN =
  /^(?:il testo e gli eventuali documenti|questo messaggio\b.*(?:confidenziale|riservat)|la presente e-?mail\b|the content of this e-?mail|this e-?mail\b.*confidential|this message\b.*confidential)/i;

function looksLikeSignatureTail(text: string): boolean {
  const lines = text.split("\n").map((line) => line.trim()).filter(Boolean);
  if (lines.length === 0) return false;
  if (SIGNATURE_MARKER_PATTERN.test(text) || SIGNATURE_ROLE_LINE_PATTERN.test(text)) return true;
  if (lines.length > 3) return false;
  return lines.every((line) =>
    line.length <= 80 &&
    !/[.!?]/.test(line) &&
    /^[A-ZÀ-ÖØ-Þ][\p{L}'’.-]*(?:\s+[A-ZÀ-ÖØ-Þ][\p{L}'’.-]*){0,5}$/u.test(line),
  );
}

function normalizeQuotedEmailHeader(line: string): string {
  return line
    .trim()
    .replace(/^(?:>\s*)+/, "")
    .replace(/^[*_`\s]+/, "")
    .replace(/[*_`]+$/, "")
    .trim();
}

function isQuotedEmailHeader(line: string): boolean {
  return QUOTED_EMAIL_HEADER.test(normalizeQuotedEmailHeader(line));
}

const FORWARDED_MESSAGE_MARKER =
  /^\s*(?:-{2,}\s*(?:forwarded message|original message|messaggio inoltrato|messaggio originale)\s*-{2,}|begin forwarded message:?|inizio messaggio inoltrato:)(?:\s+(.*))?\s*$/i;

const FORWARDED_HEADER_FIELD_PATTERN =
  /(?:^|[\s,;|])((?:from|da|mittente|date|data|sent|inviato|subject|oggetto|to|a|cc|bcc|reply-to|rispondi-a))\s*:/giu;

function getForwardedHeaderFields(line: string): string[] {
  return [...line.matchAll(FORWARDED_HEADER_FIELD_PATTERN)].map((match) => match[1].toLocaleLowerCase());
}

function extractForwardedHeaderBlock(lines: string[]): { metadata: string; body: string[] } | null {
  for (let markerIndex = 0; markerIndex < lines.length; markerIndex += 1) {
    const markerMatch = FORWARDED_MESSAGE_MARKER.exec(lines[markerIndex]);
    if (!markerMatch) continue;

    const fields = getForwardedHeaderFields(markerMatch[1] ?? "");
    let cursor = markerIndex + 1;
    while (cursor < lines.length && !lines[cursor].trim()) cursor += 1;
    while (cursor < lines.length && lines[cursor].trim()) {
      const lineFields = getForwardedHeaderFields(lines[cursor].trim().replace(/^[*_`]+|[*_`]+$/g, ""));
      if (lineFields.length === 0) break;
      fields.push(...lineFields);
      cursor += 1;
    }

    const hasSender = fields.some((field) => ["from", "da", "mittente"].includes(field));
    if (!hasSender || fields.length < 2) continue;

    while (cursor < lines.length && !lines[cursor].trim()) cursor += 1;
    const preface = lines.slice(0, markerIndex).join("\n").trimEnd();
    const originalMessage = lines.slice(cursor).join("\n").trimStart();
    const body = [preface, originalMessage].filter(Boolean).join("\n\n").split("\n");
    return {
      metadata: lines.slice(markerIndex, cursor).join("\n").trim(),
      body,
    };
  }
  return null;
}

export function splitEmailThreadDetails(details: string): EmailThreadDetails {
  const signatureLines: string[] = [];
  const quotedEmails: QuotedEmail[] = [];
  let currentHeader: string | null = null;
  let currentBody: string[] = [];

  for (const line of details.replace(/\r\n?/g, "\n").split("\n")) {
    if (isQuotedEmailHeader(line)) {
      if (currentHeader !== null) {
        quotedEmails.push({ header: currentHeader, body: currentBody.join("\n").trim() });
      }
      currentHeader = normalizeQuotedEmailHeader(line);
      currentBody = [];
    } else if (currentHeader !== null) {
      // Each quoted email is rendered in its own block, so retaining the
      // mail client's nested `>` prefixes would make long threads too narrow.
      currentBody.push(line.replace(/^\s*(?:>\s*)+/, ""));
    } else {
      signatureLines.push(line);
    }
  }

  if (currentHeader !== null) {
    quotedEmails.push({ header: currentHeader, body: currentBody.join("\n").trim() });
  }

  return {
    signatureAndFooter: signatureLines.join("\n").trim(),
    quotedEmails,
  };
}

export function splitEmailBodySections(text: string): EmailBodySections {
  const normalized = text.replace(/\r\n?/g, "\n").trim();
  const lines = normalized.split("\n");
  const firstBlank = lines.findIndex((line) => !line.trim());
  let metadata = "";
  let bodyLines = lines;

  if (firstBlank > 0 && firstBlank <= 8) {
    const possibleHeader = lines.slice(0, firstBlank);
    const headerText = possibleHeader.join("\n");
    const startsLikeHeader =
      /[\w.+-]+@[\w.-]+\.[a-z]{2,}/i.test(possibleHeader[0]) ||
      /^\s*(?:-{2,}\s*(?:forwarded|messaggio|original message)|begin forwarded message)/i.test(possibleHeader[0]);
    const headerFields = headerText.match(
      /\b(?:tramite|via|from|da|date|data|sent|inviato|subject|oggetto)\b|(?:\bto\b|\ba\b)\s*:|(?:\bto\b|\ba\b)\s+[\w.+-]+@|(?:lun|mar|mer|gio|ven|sab|dom)\s+\d{1,2}\s+(?:gen|feb|mar|apr|mag|giu|lug|ago|set|ott|nov|dic)/gi,
    ) ?? [];

    if (startsLikeHeader && headerFields.length >= 2) {
      metadata = possibleHeader.join("\n").trim();
      bodyLines = lines.slice(firstBlank + 1);
    }
  }

  const forwardedHeader = extractForwardedHeaderBlock(bodyLines);
  if (forwardedHeader) {
    metadata = [metadata, forwardedHeader.metadata].filter(Boolean).join("\n\n");
    bodyLines = forwardedHeader.body;
  }

  // Some mail clients put the closing phrase on the same line as the message
  // (for example, "Sì, ... Buona giornata AV"). In that case a sign-off-only
  // split misses the entire quoted chain. Find the first quoted-message header
  // independently, then keep everything after it in the details section.
  const firstQuotedHeader = bodyLines.findIndex(isQuotedEmailHeader);
  const quotedLines = firstQuotedHeader >= 0 ? bodyLines.slice(firstQuotedHeader) : [];
  if (firstQuotedHeader >= 0) {
    bodyLines = bodyLines.slice(0, firstQuotedHeader);
  }

  const quotedDetails = quotedLines.join("\n").trim();

  // Hide clearly marked sign-offs, legal notices, and signature tails while
  // leaving ambiguous trailing text visible.
  let signatureStart = -1;
  let signOffMatch: RegExpMatchArray | null = null;
  const legalFooterIndex = bodyLines.findIndex((line) =>
    LEGAL_FOOTER_START_PATTERN.test(line.trim().replace(/^[>*_`\s]+/, "")),
  );
  if (legalFooterIndex >= 0) {
    const previousLine = bodyLines[legalFooterIndex - 1] ?? "";
    signatureStart = /^\s*--\s*$/.test(previousLine) ? legalFooterIndex - 1 : legalFooterIndex;
  }

  const mobileSignatureIndex = bodyLines.findIndex(
    (line, index) => index >= Math.max(0, bodyLines.length - 3) && MOBILE_SIGNATURE_PATTERN.test(line),
  );
  if (signatureStart < 0 && mobileSignatureIndex >= 0) signatureStart = mobileSignatureIndex;

  for (let index = Math.max(0, bodyLines.length - 12); signatureStart < 0 && index < bodyLines.length; index += 1) {
    const match = bodyLines[index].match(SIGN_OFF_PATTERN);
    if (!match) continue;

    const beforeSignOff = bodyLines[index].slice(0, match.index ?? 0).trim();
    const followingText = bodyLines.slice(index + 1).join("\n").trim();
    if (
      (!beforeSignOff && !followingText) ||
      (followingText && looksLikeSignatureTail(followingText))
    ) {
      signatureStart = index;
      signOffMatch = match;
      break;
    }
  }

  if (signatureStart < 0) {
    const separatorIndex = bodyLines.findIndex((line) => /^\s*--\s*$/.test(line));
    if (separatorIndex >= 0) {
      const tail = bodyLines.slice(separatorIndex + 1).join("\n").trim();
      if (tail && SIGNATURE_MARKER_PATTERN.test(tail)) signatureStart = separatorIndex;
    }
  }

  let messageLines = bodyLines;
  let signature = "";
  if (signatureStart >= 0) {
    const signatureLines = bodyLines.slice(signatureStart);
    if (signOffMatch) {
      const line = bodyLines[signatureStart];
      const signOffOffset = signOffMatch.index ?? 0;
      const messagePrefix = line.slice(0, signOffOffset).trimEnd();
      signatureLines[0] = line.slice(signOffOffset).trim();
      messageLines = bodyLines.slice(0, signatureStart);
      if (messagePrefix) messageLines.push(messagePrefix);
    } else {
      messageLines = bodyLines.slice(0, signatureStart);
    }
    signature = signatureLines.join("\n").trim();
  }

  return {
    metadata,
    message: messageLines.join("\n").trim(),
    signature,
    details: quotedDetails,
  };
}

export function parseEmailHeaderDetails(text: string): EmailHeaderDetails {
  const details: EmailHeaderDetails = { from: "", to: "", date: "", subject: "" };
  const labelPattern = /(?:^|[\s,;|])((?:from|da|mittente|to|a|date|data|sent|inviato|subject|oggetto))\s*:\s*/giu;
  const matches = [...text.matchAll(labelPattern)];
  const keys: Record<string, keyof EmailHeaderDetails> = {
    from: "from",
    da: "from",
    mittente: "from",
    to: "to",
    a: "to",
    date: "date",
    data: "date",
    sent: "date",
    inviato: "date",
    subject: "subject",
    oggetto: "subject",
  };

  matches.forEach((match, index) => {
    const key = keys[match[1].toLocaleLowerCase()];
    if (!key || details[key]) return;
    const start = (match.index ?? 0) + match[0].length;
    const nextStart = matches[index + 1]?.index ?? text.length;
    details[key] = text
      .slice(start, nextStart)
      .replace(/^[\s*_`]+|[\s*_`]+$/g, "")
      .trim();
  });

  return details;
}

export function formatEmailMessage(text: string): string {
  const formattedLines: string[] = [];
  for (const line of text.replace(/\r\n?/g, "\n").replace(/\u00a0/g, " ").split("\n")) {
    const bulletMarkers = [...line.matchAll(/•\s*/gu)];
    if (bulletMarkers.length === 0) {
      const trimmedLine = line.trim();
      if (/^(?:n\.?\s*b\.?|nota:|in caso di|si precisa che)\b/i.test(trimmedLine) && formattedLines.at(-1)?.trim()) {
        formattedLines.push("");
      }
      formattedLines.push(line.trimEnd());
      continue;
    }

    const firstMarker = bulletMarkers[0];
    const prefix = line.slice(0, firstMarker.index).trim().replace(/[;,]+$/, "");
    if (prefix) formattedLines.push(prefix, "");

    const postscript: string[] = [];
    bulletMarkers.forEach((marker, index) => {
      const start = (marker.index ?? 0) + marker[0].length;
      const end = bulletMarkers[index + 1]?.index ?? line.length;
      let item = line.slice(start, end).trim().replace(/^[;,\s]+|[;,\s]+$/g, "");
      if (!item) return;

      if (index === bulletMarkers.length - 1) {
        const contextStart = item.search(/;\s*(?=(?:in caso di|n\.?\s*b\.?|nota\b|qualora|si precisa|si informa)\b)/i);
        if (contextStart >= 0) {
          postscript.push(item.slice(contextStart).replace(/^;\s*/, "").trim());
          item = item.slice(0, contextStart).trim();
        }
      }
      if (item) formattedLines.push(`- ${item}`);
    });

    if (postscript.length > 0) formattedLines.push("", ...postscript);
  }

  return formattedLines.join("\n").replace(/\n{3,}/g, "\n\n").trim();
}

export function compactEmailDetailLinks(text: string): string {
  const protectedSegments: string[] = [];
  let result = text.replace(/(`[^`]*`|\[[^\]]+\]\([^)]+\))/g, (segment) => {
    const index = protectedSegments.push(segment) - 1;
    return `\u0000${index}\u0000`;
  });

  result = result.replace(
    /<\s*(https?:\/\/[^>\s]+)\s*>|https?:\/\/[^\s<>"'`)\]]+/gi,
    (match, angleUrl: string | undefined) => {
      const url = angleUrl ?? match;
      const label = /google\.[^/]+\/maps/i.test(url) ? 'mappa' : 'link';
      return `[${label}](${url})`;
    },
  );

  return result.replace(/\u0000(\d+)\u0000/g, (_match, index: string) => protectedSegments[Number(index)]);
}
