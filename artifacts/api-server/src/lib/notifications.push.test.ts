import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => {
  const organizationsTable = { isSharedWorkspace: "organizations.isSharedWorkspace" };
  const groupsTable = { id: "groups.id", name: "groups.name", organizationId: "groups.organizationId" };
  const groupMembersTable = { userId: "groupMembers.userId", groupId: "groupMembers.groupId" };
  const usersTable = {
    id: "users.id",
    role: "users.role",
    name: "users.name",
    email: "users.email",
    expoPushToken: "users.expoPushToken",
    preferredLanguage: "users.preferredLanguage",
    isActive: "users.isActive",
  };
  const notificationPreferencesTable = {
    userId: "notificationPreferences.userId",
    type: "notificationPreferences.type",
    inApp: "notificationPreferences.inApp",
    email: "notificationPreferences.email",
  };

  return {
    db: {
      select: vi.fn(),
      insert: vi.fn(),
    },
    organizationsTable,
    usersTable,
    notificationPreferencesTable,
    notificationsTable: { notificationText: "notifications.notificationText" },
    workspaceMembershipsTable: { userId: "members.userId", role: "members.role" },
    ticketSubscriptionsTable: {
      userId: "subscriptions.userId",
      ticketId: "subscriptions.ticketId",
      organizationId: "subscriptions.organizationId",
    },
    ticketsTable: {
      visibility: "tickets.visibility",
      id: "tickets.id",
      organizationId: "tickets.organizationId",
      createdBy: "tickets.createdBy",
      assignedTo: "tickets.assignedTo",
      assignedToGroup: "tickets.assignedToGroup",
    },
    groupsTable,
    groupMembersTable,
    insertedNotifications: [] as Array<Array<Record<string, unknown>>>,
    inArrayArguments: [] as unknown[][],
    fetch: vi.fn(),
    loggerWarn: vi.fn(),
  };
});

vi.mock("drizzle-orm", () => ({
  and: (...values: unknown[]) => values,
  eq: (...values: unknown[]) => values,
  inArray: (...values: unknown[]) => {
    mocks.inArrayArguments.push(values);
    return values;
  },
  ne: (...values: unknown[]) => values,
}));

vi.mock("@workspace/db", () => ({
  db: mocks.db,
  organizationsTable: mocks.organizationsTable,
  usersTable: mocks.usersTable,
  notificationPreferencesTable: mocks.notificationPreferencesTable,
  notificationsTable: mocks.notificationsTable,
  workspaceMembershipsTable: mocks.workspaceMembershipsTable,
  ticketSubscriptionsTable: mocks.ticketSubscriptionsTable,
  ticketsTable: mocks.ticketsTable,
  groupsTable: mocks.groupsTable,
  groupMembersTable: mocks.groupMembersTable,
}));

vi.mock("./email", () => ({
  sendEmailForOrg: vi.fn().mockResolvedValue({ ok: true }),
  buildNotificationEmail: vi.fn(),
}));

vi.mock("./appUrl", () => ({
  appBaseUrl: () => "https://taskdesk.example",
}));

vi.mock("./logger", () => ({
  logger: { warn: mocks.loggerWarn, info: vi.fn() },
}));

import {
  createNotificationsForOrg,
  createNotificationsForSubscribers,
} from "./notifications";

describe("push notification localization", () => {
  afterEach(() => vi.unstubAllGlobals());

  beforeEach(() => {
    vi.clearAllMocks();
    mocks.insertedNotifications.length = 0;
    mocks.inArrayArguments.length = 0;

    const selectResults: unknown[][] = [
      [{
        visibility: "organization",
        organizationId: 5,
        createdBy: 11,
        assignedTo: 22,
        assignedToGroup: null,
      }],
      [{ shared: false }],
      [],
      [{ id: 11, role: "user" }, { id: 22, role: "user" }, { id: 33, role: "user" }],
      [
        {
          id: 11,
          name: "Giulia",
          email: null,
          expoPushToken: "expo-token-it",
          preferredLanguage: "it",
        },
        {
          id: 22,
          name: "Jamie",
          email: null,
          expoPushToken: "expo-token-en",
          preferredLanguage: "en",
        },
      ],
      [],
    ];
    mocks.db.select.mockImplementation(() => {
      const result = selectResults.shift() ?? [];
      const query: any = {
        from: () => query,
        innerJoin: () => query,
        where: () => query,
        limit: () => query,
        then: (resolve: (value: unknown) => unknown, reject: (reason: unknown) => unknown) =>
          Promise.resolve(result).then(resolve, reject),
      };
      return query;
    });

    mocks.db.insert.mockImplementation(() => ({
      values: (values: Array<Record<string, unknown>>) => {
        mocks.insertedNotifications.push(values);
        return Promise.resolve();
      },
    }));

    vi.stubGlobal("fetch", mocks.fetch);
    mocks.fetch.mockResolvedValue({
      ok: true,
      json: async () => ({
        data: [{ status: "ok" }, { status: "ok" }],
      }),
    });
  });

  it("renders a custom status in each recipient language for push and in-app notifications", async () => {
    await createNotificationsForOrg(
      5,
      99,
      {
        key: "ticket_status_changed",
        actorName: "Alex",
        ticketNumber: 42,
        status: "In revisione",
        statusLabels: { it: "Da verificare", en: "Under review" },
        ticketTitle: "Printer offline",
      },
      "ticket_status_changed",
      42,
    );

    expect(mocks.fetch).toHaveBeenCalledTimes(1);
    const [, request] = mocks.fetch.mock.calls[0] as [string, RequestInit];
    const pushMessages = JSON.parse(request.body as string) as Array<{
      to: string;
      body: string;
      title: string;
    }>;

    expect(pushMessages).toEqual([
      {
        to: "expo-token-it",
        sound: "default",
        title: "TaskDesk",
        body: 'Alex ha cambiato lo stato del ticket #42 in "Da verificare": "Printer offline"',
        data: { ticketId: 42 },
      },
      {
        to: "expo-token-en",
        sound: "default",
        title: "TaskDesk",
        body: 'Alex changed the status of ticket #42 to "Under review": "Printer offline"',
        data: { ticketId: 42 },
      },
    ]);

    expect(mocks.insertedNotifications).toHaveLength(1);
    const inAppTextByUser = new Map(
      mocks.insertedNotifications[0].map((notification) => [
        notification.userId,
        notification.notificationText,
      ]),
    );
    expect(inAppTextByUser.get(11)).toBe(pushMessages[0].body);
    expect(inAppTextByUser.get(22)).toBe(pushMessages[1].body);
  });

  it.each([
    {
      kind: "direct",
      content: {
        key: "ticket_mentioned" as const,
        actorName: "Alex",
        ticketNumber: 42,
        ticketTitle: "Printer offline",
      },
      expectedBody: 'Alex mentioned you in ticket #42: "Printer offline"',
    },
    {
      kind: "group",
      content: {
        key: "group_mentioned" as const,
        actorName: "Alex",
        groupName: "Support",
        ticketNumber: 42,
        ticketTitle: "Printer offline",
      },
      expectedBody: 'Alex mentioned the group "Support" in ticket #42: "Printer offline"',
    },
  ])("uses localized $kind mention text in ticket pushes", async ({ content, expectedBody }) => {
    const selectResults: unknown[][] = [
      [{
        visibility: "organization",
        organizationId: 5,
        createdBy: 99,
        assignedTo: null,
        assignedToGroup: null,
      }],
      [{ shared: false }],
      [{ userId: 11 }],
      [{ id: 11, role: "user" }],
      [{
        id: 11,
        name: "Jamie",
        email: null,
        expoPushToken: "mention-push-token",
        preferredLanguage: "en",
      }],
      [],
    ];
    mocks.db.select.mockImplementation(() => {
      const result = selectResults.shift() ?? [];
      const query: any = {
        from: () => query,
        innerJoin: () => query,
        where: () => query,
        limit: () => query,
        then: (resolve: (value: unknown) => unknown, reject: (reason: unknown) => unknown) =>
          Promise.resolve(result).then(resolve, reject),
      };
      return query;
    });

    await createNotificationsForSubscribers(
      42,
      content,
      99,
      "ticket_commented",
      5,
    );

    await vi.waitFor(() => expect(mocks.fetch).toHaveBeenCalledTimes(1));
    const [, request] = mocks.fetch.mock.calls[0] as [string, RequestInit];
    expect(JSON.parse(request.body as string)).toEqual([{
      to: "mention-push-token",
      sound: "default",
      title: "TaskDesk",
      body: expectedBody,
      data: { ticketId: 42 },
    }]);
    expect(mocks.insertedNotifications[0]).toEqual([
      expect.objectContaining({
        userId: 11,
        organizationId: 5,
        ticketId: 42,
        type: "ticket_commented",
        notificationText: expectedBody,
      }),
    ]);
  });

  it("logs per-ticket Expo errors without logging push tokens or message text", async () => {
    mocks.fetch.mockResolvedValue({
      ok: true,
      json: async () => ({
        data: [
          { status: "ok" },
          {
            status: "error",
            message: "The recipient device is not registered",
            details: { error: "DeviceNotRegistered" },
          },
        ],
      }),
    });

    await createNotificationsForOrg(
      5,
      99,
      {
        key: "ticket_status_changed",
        actorName: "Alex",
        ticketNumber: 42,
        status: "Open",
        ticketTitle: "Confidential title",
      },
      "ticket_status_changed",
      42,
    );

    await vi.waitFor(() => {
      expect(mocks.loggerWarn).toHaveBeenCalledWith(
        {
          messageCount: 2,
          ticketCount: 2,
          acceptedCount: 1,
          failures: [{
            index: 1,
            status: "error",
            code: "DeviceNotRegistered",
            message: "The recipient device is not registered",
          }],
        },
        "expo push tickets not accepted",
      );
    });
    const loggedText = JSON.stringify(mocks.loggerWarn.mock.calls);
    expect(loggedText).not.toContain("expo-token-it");
    expect(loggedText).not.toContain("expo-token-en");
    expect(loggedText).not.toContain("Open");
  });

  it("logs HTTP-level Expo failures with the response error", async () => {
    mocks.fetch.mockResolvedValue({
      ok: false,
      status: 503,
      json: async () => ({
        errors: [{ code: "SERVICE_UNAVAILABLE", message: "Push service unavailable" }],
      }),
    });

    await createNotificationsForOrg(
      5,
      99,
      {
        key: "ticket_status_changed",
        actorName: "Alex",
        ticketNumber: 42,
        status: "Open",
        ticketTitle: "Confidential title",
      },
      "ticket_status_changed",
      42,
    );

    await vi.waitFor(() => {
      expect(mocks.loggerWarn).toHaveBeenCalledWith(
        {
          status: 503,
          messageCount: 2,
          errors: [{ code: "SERVICE_UNAVAILABLE", message: "Push service unavailable" }],
        },
        "expo push send failed",
      );
    });
  });

  it("notifies ticket openers, assignees, group members and followers only", async () => {
    const selectResults: unknown[][] = [
      [{
        visibility: "organization",
        organizationId: 5,
        createdBy: 11,
        assignedTo: 22,
        assignedToGroup: "Support",
      }],
      [{ shared: false }],
      [{ userId: 33 }, { userId: 66 }],
      [
        { id: 11, role: "user" },
        { id: 22, role: "user" },
        { id: 33, role: "user" },
        { id: 44, role: "user" },
        { id: 55, role: "user" },
        { id: 66, role: "user" },
      ],
      [{ id: 99 }],
      [{ userId: 44 }],
      [11, 22, 33, 44].map((id) => ({
        id,
        name: `User ${id}`,
        email: null,
        expoPushToken: null,
        preferredLanguage: "en",
      })),
      [],
    ];
    mocks.db.select.mockImplementation(() => {
      const result = selectResults.shift() ?? [];
      const query: any = {
        from: () => query,
        innerJoin: () => query,
        where: () => query,
        limit: () => query,
        then: (resolve: (value: unknown) => unknown, reject: (reason: unknown) => unknown) =>
          Promise.resolve(result).then(resolve, reject),
      };
      return query;
    });

    await createNotificationsForSubscribers(
      42,
      {
        key: "ticket_commented",
        actorName: "Actor",
        ticketNumber: 42,
        ticketTitle: "Support request",
      },
      66,
      "ticket_commented",
      5,
    );

    expect(mocks.insertedNotifications).toHaveLength(1);
    expect(mocks.insertedNotifications[0].map(({ userId }) => userId)).toEqual([11, 22, 33, 44]);
    expect(mocks.inArrayArguments[0]).toEqual([
      mocks.usersTable.id,
      [11, 22, 33, 44],
    ]);
  });

  it("rejects a ticket notification scoped to a different organization", async () => {
    const selectResults: unknown[][] = [[{
      visibility: "organization",
      organizationId: 5,
      createdBy: 11,
      assignedTo: 22,
      assignedToGroup: null,
    }]];
    mocks.db.select.mockImplementation(() => {
      const result = selectResults.shift() ?? [];
      const query: any = {
        from: () => query,
        innerJoin: () => query,
        where: () => query,
        limit: () => query,
        then: (resolve: (value: unknown) => unknown, reject: (reason: unknown) => unknown) =>
          Promise.resolve(result).then(resolve, reject),
      };
      return query;
    });

    await createNotificationsForSubscribers(
      42,
      {
        key: "ticket_commented",
        actorName: "Actor",
        ticketNumber: 42,
        ticketTitle: "Support request",
      },
      66,
      "ticket_commented",
      6,
    );

    expect(mocks.insertedNotifications).toHaveLength(0);
    expect(mocks.db.select).toHaveBeenCalledOnce();
  });
});
