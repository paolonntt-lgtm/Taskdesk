import express from "express";
import { afterEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  processInboundEmail: vi.fn(async () => undefined),
  db: { select: vi.fn() },
}));

vi.mock("@workspace/db", () => ({
  db: mocks.db,
  inboundEmailChannelsTable: {},
}));

vi.mock("drizzle-orm", () => ({
  eq: (...args: unknown[]) => args,
}));

vi.mock("../lib/ticketFromEmail", () => ({
  processInboundEmail: mocks.processInboundEmail,
}));

import router from "./inboundEmail";

describe("inbound email webhook threading metadata", () => {
  let server: ReturnType<express.Express["listen"]> | undefined;

  afterEach(async () => {
    if (server) {
      await new Promise<void>((resolve) => server!.close(() => resolve()));
      server = undefined;
    }
    vi.clearAllMocks();
  });

  it.each([
    {
      format: "a forwarded-message separator",
      subject: "Fwd: Support request",
      text: "FYI\n\n---------- Forwarded message ---------\nFrom: customer@acme.example\nSubject: Support request",
      originalSenderEmail: "customer@acme.example",
      originalRecipientEmails: [],
      forwardedMessageDetected: true,
    },
    {
      format: "inline Italian headers without a separator",
      subject: "Re: Richiesta cliente",
      text: [
        "Ciao, ti inoltro la mail.",
        "",
        "Da: Cliente Demo cliente@example.test",
        "Inviato: lunedì 23 novembre 2026 17:01",
        "A: Mittente Esterno <inoltrante@example.test>",
        "Oggetto: Re: Richiesta cliente",
        "",
        "Possiamo procedere con l'addebito?",
      ].join("\n"),
      originalSenderEmail: "cliente@example.test",
      originalRecipientEmails: ["inoltrante@example.test"],
      forwardedMessageDetected: true,
    },
    {
      format: "a self-forwarded invitation",
      subject: "Invito al portale",
      text: [
        "Ti inoltro l'invito che avevo inviato.",
        "",
        "---------- Messaggio inoltrato ---------",
        "Da: operatore@example.test",
        "Inviato: martedì 24 novembre 2026 09:15",
        "A: cliente@example.test",
        "Oggetto: Invito al portale",
        "",
        "Puoi accedere da questo link.",
      ].join("\n"),
      originalSenderEmail: "operatore@example.test",
      originalRecipientEmails: ["cliente@example.test"],
      forwardedMessageDetected: true,
    },
  ])("passes the original sender from $format into ticket processing", async ({
    subject,
    text,
    originalSenderEmail,
    originalRecipientEmails,
    forwardedMessageDetected,
  }) => {
    const app = express();
    app.use(express.json());
    app.use((req, _res, next) => {
      (req as any).log = { info: vi.fn(), warn: vi.fn(), error: vi.fn() };
      next();
    });
    app.use(router);
    server = app.listen(0);
    await new Promise<void>((resolve) => server!.once("listening", resolve));

    const address = server.address();
    if (!address || typeof address === "string") throw new Error("Test server did not bind to a TCP port");

    const response = await fetch(`http://127.0.0.1:${address.port}/inbound-email`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        from: "Mittente Esterno <inoltrante@example.test>",
        subject,
        text,
        messageId: "<forwarded-message@forwarding.example>",
        conversationId: "conversation-789",
      }),
    });

    expect(response.status).toBe(200);
    expect(mocks.processInboundEmail).toHaveBeenCalledWith(expect.objectContaining({
      fromEmail: "inoltrante@example.test",
      originalSenderEmail,
      originalRecipientEmails,
      forwardedMessageDetected,
      messageId: "<forwarded-message@forwarding.example>",
      conversationId: "conversation-789",
    }));
  });
});
