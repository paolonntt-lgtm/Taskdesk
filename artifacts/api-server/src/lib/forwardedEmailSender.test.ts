import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import {
  extractForwardedEmailDetails,
  extractForwardedSender,
  extractForwardedDetailsFromEmbeddedEmail,
  extractForwardedDetailsFromProviderAttachments,
  extractSenderFromEmbeddedEmail,
  extractSenderFromProviderAttachments,
} from "./forwardedEmailSender";

const fixture = (name: string) =>
  readFileSync(fileURLToPath(new URL(`./fixtures/${name}`, import.meta.url)), "utf8");

describe("forwarded email sender extraction", () => {
  it("extracts a unique sender from an English forwarded-message block", () => {
    expect(extractForwardedSender(
      "FYI\n\n---------- Forwarded message ---------\nFrom: Client <client@example.it>\nSubject: Invoice",
    )).toBe("client@example.it");
  });

  it("extracts a sender from an Italian forwarded-message block", () => {
    expect(extractForwardedSender(
      "Ti inoltro la richiesta.\n\n---------- Messaggio inoltrato ---------\nDa: cliente@example.it\nOggetto: Supporto",
    )).toBe("cliente@example.it");
  });

  it("extracts the original recipient when someone forwards their own sent message", () => {
    expect(extractForwardedEmailDetails([
      "FYI, I invited this customer earlier.",
      "",
      "---------- Forwarded message ---------",
      "From: Sender <sender@example.test>",
      "Date: Tue, 24 Nov 2026 09:15:00 +0100",
      "Subject: Invitation",
      "To: Customer <customer@example.test>",
      "",
      "Your account is ready.",
    ].join("\n"))).toEqual({
      senderEmail: "sender@example.test",
      recipientEmails: ["customer@example.test"],
    });
  });

  it("extracts multiple original recipients without treating CC as To", () => {
    expect(extractForwardedEmailDetails([
      "------ Messaggio inoltrato --------",
      "Da: mittente@example.test",
      "A: Cliente <cliente@example.test>, Altro <altro@example.test>",
      "Cc: collega@example.test",
      "Oggetto: Invito",
      "",
      "Testo",
    ].join("\n"))).toEqual({
      senderEmail: "mittente@example.test",
      recipientEmails: ["cliente@example.test", "altro@example.test"],
    });
  });

  it("extracts Mittente after other headers in an Italian forwarded block", () => {
    expect(extractForwardedSender(
      "------ Messaggio Inoltrato --------\n" +
      "Oggetto: Riduzione orario dipendente\n" +
      "Data: Fri, 30 Oct 2026 14:07:07 +0100\n" +
      "Mittente: Domowellness SSD ARL <domowellnessssdarl@gmail.com>\n" +
      "A: Enrico <enrico@example.it>\n\n" +
      "Ciao, attendo lettera.",
    )).toBe("domowellnessssdarl@gmail.com");
  });

  it("does not treat an arbitrary From line as an original sender", () => {
    expect(extractForwardedSender("From: client@example.it\nThis is just body text.")).toBeNull();
  });

  it("extracts an original sender from inline Italian headers without a forwarding separator", () => {
    expect(extractForwardedSender([
      "Ciao, ti inoltro la mail.",
      "",
      "Da: Cliente Demo cliente@example.test",
      "Inviato: lunedì 23 novembre 2026 17:01",
      "A: Mittente Esterno <inoltrante@example.test>",
      "Oggetto: Re: Richiesta cliente",
      "",
      "Possiamo procedere con l'addebito?",
    ].join("\n"))).toBe("cliente@example.test");
  });

  it("requires multiple forwarded headers before accepting an unmarked From line", () => {
    expect(extractForwardedSender([
      "From: client@example.it",
      "Subject: A quoted example",
      "",
      "This is just body text.",
    ].join("\n"))).toBeNull();
  });

  it.each([
    ["Gmail", "forwarded-email-gmail.txt", "riley@example.com"],
    ["Outlook", "forwarded-email-outlook.txt", "jordan@example.net"],
    ["Apple Mail", "forwarded-email-apple-mail.txt", "casey@example.org"],
  ])("extracts the original sender from a sanitized %s fixture", (_client, filename, sender) => {
    expect(extractForwardedSender(fixture(filename))).toBe(sender);
  });

  it("does not search body text after a forwarding marker for a pretend From header", () => {
    expect(extractForwardedSender(
      "---------- Forwarded message ---------\n" +
      "Here is some unrelated text.\n" +
      "From: unrelated@example.com",
    )).toBeNull();
  });

  it("stops reading forwarded headers when the header block ends", () => {
    expect(extractForwardedSender(
      "---------- Forwarded message ---------\n" +
      "Date: Tue, 12 May 2026\n" +
      "\n" +
      "From: unrelated@example.com",
    )).toBeNull();
  });

  it("extracts original From and To headers from an embedded RFC 822 attachment", () => {
    const raw = [
      "Content-Type: multipart/mixed; boundary=mailpart",
      "",
      "--mailpart",
      "Content-Type: message/rfc822",
      "Content-Disposition: attachment; filename=original.eml",
      "",
      "From: Client <client@example.it>",
      "To: Support <support@example.test>",
      "Subject: Hello",
      "",
      "Message body",
      "--mailpart--",
    ].join("\r\n");
    expect(extractSenderFromEmbeddedEmail(raw)).toBe("client@example.it");
    expect(extractForwardedDetailsFromEmbeddedEmail(raw)).toEqual({
      senderEmail: "client@example.it",
      recipientEmails: ["support@example.test"],
    });
  });

  it("extracts original From and To from a provider EML attachment", () => {
    const content = Buffer.from(
      "From: client@example.it\r\nTo: support@example.test\r\nSubject: Hello\r\n\r\nBody",
    ).toString("base64");
    expect(extractSenderFromProviderAttachments([{
      filename: "forwarded.eml",
      content_type: "application/octet-stream",
      content,
    }])).toBe("client@example.it");
    expect(extractForwardedDetailsFromProviderAttachments([{
      filename: "forwarded.eml",
      content_type: "application/octet-stream",
      content,
    }])).toEqual({
      senderEmail: "client@example.it",
      recipientEmails: ["support@example.test"],
    });
  });
});
