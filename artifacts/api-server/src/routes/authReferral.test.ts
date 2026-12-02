import express from "express";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  db: { select: vi.fn(), insert: vi.fn() },
  createSession: vi.fn(),
  attachReferralAtSignup: vi.fn(),
  getUserPermissionSummary: vi.fn(),
  inserted: [] as Array<{ table: unknown; values: Record<string, unknown> }>,
}));

vi.mock("@workspace/db", () => {
  const usersTable = { id: {}, email: {}, isSuperAdmin: {}, isActive: {} };
  const organizationsTable = { id: {}, name: {} };
  const settingsTable = {};
  return {
    db: mocks.db,
    usersTable,
    organizationsTable,
    settingsTable,
    groupMembersTable: {},
    groupsTable: {},
  };
});

vi.mock("drizzle-orm", () => ({
  eq: vi.fn(() => ({})),
  and: vi.fn(() => ({})),
  sql: vi.fn(() => ({})),
}));

vi.mock("../lib/session", () => ({
  SESSION_COOKIE_MAX_AGE: 2_592_000,
  SESSION_COOKIE_SHORT_MAX_AGE: 86_400,
  SESSION_SHORT_TTL_MS: 86_400_000,
  createSession: mocks.createSession,
  destroySession: vi.fn(),
  getSessionId: vi.fn(),
  getCurrentUserId: vi.fn(),
}));

vi.mock("../lib/rateLimiter", () => ({
  loginRateLimiter: (_req: unknown, _res: unknown, next: () => void) => next(),
  registerRateLimiter: (_req: unknown, _res: unknown, next: () => void) => next(),
}));

vi.mock("../lib/email", () => ({
  sendEmail: vi.fn(),
  buildRegistrationNotificationEmail: vi.fn(() => ({ subject: "", html: "", text: "" })),
}));

vi.mock("../lib/groupPermissions", () => ({
  getUserPermissionSummary: mocks.getUserPermissionSummary,
}));

vi.mock("../referralService", () => ({
  attachReferralAtSignup: mocks.attachReferralAtSignup,
}));

vi.mock("./settings", () => ({
  STANDARD_CATEGORIES: [],
  DEFAULT_LOCATIONS: [],
}));

describe("password signup referral attribution", () => {
  let server: Server;
  let baseUrl: string;

  beforeAll(async () => {
    const { default: authRouter } = await import("./auth");
    const app = express();
    app.use(express.json());
    app.use("/api", authRouter);
    server = createServer(app);
    await new Promise<void>((resolve, reject) => {
      server.once("error", reject);
      server.listen(0, "127.0.0.1", resolve);
    });
    baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });

  beforeEach(async () => {
    vi.clearAllMocks();
    mocks.inserted = [];
    mocks.createSession.mockResolvedValue("new-session");
    mocks.attachReferralAtSignup.mockResolvedValue(true);
    mocks.getUserPermissionSummary.mockResolvedValue({ effectivePermissions: [] });

    const { usersTable, organizationsTable } = await import("@workspace/db");
    mocks.db.select.mockImplementation(() => {
      const query: Record<string, ReturnType<typeof vi.fn>> = {};
      query.from = vi.fn(() => query);
      query.where = vi.fn(async () => []);
      return query;
    });
    mocks.db.insert.mockImplementation((table: unknown) => {
      const query: Record<string, ReturnType<typeof vi.fn>> = {};
      let values: Record<string, unknown> = {};
      query.values = vi.fn((input: Record<string, unknown>) => {
        values = input;
        return query;
      });
      query.returning = vi.fn(async () => {
        mocks.inserted.push({ table, values });
        if (table === organizationsTable) return [{ id: 91, name: values.name }];
        if (table === usersTable) {
          return [{
            id: 92,
            name: values.name,
            email: values.email,
            role: values.role,
            organizationId: values.organizationId,
            isActive: true,
            passwordHash: values.passwordHash,
          }];
        }
        return [];
      });
      query.onConflictDoNothing = vi.fn(() => {
        mocks.inserted.push({ table, values });
        return query;
      });
      return query;
    });
  });

  afterAll(async () => {
    if (server) {
      await new Promise<void>((resolve, reject) => {
        server.close((error) => error ? reject(error) : resolve());
      });
    }
  });

  it.each([true, false])(
    "passes the referral code to attribution when application is %s and preserves UTM attribution",
    async (applied) => {
      const privateReferrerEmail = "referrer.private@example.test";
      const privateReferrerOrganization = "Private Referrer Organization";
      mocks.attachReferralAtSignup.mockResolvedValue(applied);

      const response = await fetch(`${baseUrl}/api/auth/register`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          name: "New Admin",
          email: "New.Admin@Example.test",
          password: "password123",
          organizationName: " New Organization ",
          profession: "consulenti-del-lavoro",
          referralCode: "ReferralCode_123",
          utmSource: "partner",
          utmMedium: "email",
          utmCampaign: "autumn",
        }),
      });

      expect(response.status).toBe(201);
      const responseText = await response.text();
      expect(responseText).not.toContain(privateReferrerEmail);
      expect(responseText).not.toContain(privateReferrerOrganization);
      expect(responseText).not.toContain("ReferralCode_123");
      const { organizationsTable, settingsTable } = await import("@workspace/db");
      const orgInsert = mocks.inserted.find((entry) => entry.table === organizationsTable);
      expect(orgInsert?.values).toMatchObject({
        name: "New Organization",
        profession: "consulenti-del-lavoro",
        businessType: "professional_studio",
        utmSource: "partner",
        utmMedium: "email",
        utmCampaign: "autumn",
      });
      const settingsInsert = mocks.inserted.find((entry) => entry.table === settingsTable);
      const savedSettings = settingsInsert?.values as unknown as Array<{ key: string; value: string }>;
      expect(savedSettings.find((setting) => setting.key === "org_91_categories")?.value).toBe(
        JSON.stringify([
          "Agenzia delle Entrate",
          "Agenzia di Riscossione",
          "Cedolini",
          "Chiamate",
          "Collocamento",
          "Durc",
          "Edilcassa",
          "F24",
          "Fatturazione",
          "Generale",
          "Inail",
          "Inps",
        ]),
      );
      expect(mocks.attachReferralAtSignup).toHaveBeenCalledWith(
        "ReferralCode_123",
        91,
        "new.admin@example.test",
      );
    },
  );

  it("rejects registration without a profession before creating an organization", async () => {
    const response = await fetch(`${baseUrl}/api/auth/register`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        name: "New Admin",
        email: "missing.profession@example.test",
        password: "password123",
        organizationName: "New Organization",
      }),
    });

    expect(response.status).toBe(400);
    expect(mocks.inserted).toHaveLength(0);
  });
});
