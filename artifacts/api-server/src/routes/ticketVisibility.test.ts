import { createServer, type Server } from "node:http";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  db,
  clientsTable,
  commentReactionsTable,
  groupMembersTable,
  groupsTable,
  notificationsTable,
  organizationsTable,
  pool,
  sessionsTable,
  ticketActivityLogsTable,
  ticketAttachmentsTable,
  ticketChecklistsTable,
  ticketChecklistItemsTable,
  ticketCommentsTable,
  ticketInternalNotesTable,
  ticketSubscriptionsTable,
  ticketStatusesTable,
  ticketsTable,
  usersTable,
} from "@workspace/db";
import { eq, inArray, sql } from "drizzle-orm";
import app from "../app";
import { createSession } from "../lib/session";
import { ObjectStorageService } from "../lib/objectStorage";

type HttpResult = {
  status: number;
  body: any;
  headers: Headers;
};

const runId = crypto.randomUUID();
let server: Server;
let baseUrl: string;
let organizationId: number;
let otherOrganizationId: number;
let adminId: number;
let userId: number;
let mentionUserId: number;
let otherAdminId: number;
let notesGroupId: number;
let adminSessionId: string;
let userSessionId: string;
let mentionUserSessionId: string;
let otherAdminSessionId: string;
const privateAttachmentObjectPath = `/objects/${runId}/private.txt`;
const objectStorageService = new ObjectStorageService();
let privateAttachmentUploaded = false;
const createdTicketIds: number[] = [];
const createdClientIds: number[] = [];

async function request(
  path: string,
  sessionId: string,
  init: RequestInit = {},
): Promise<HttpResult> {
  const headers = new Headers(init.headers);
  headers.set("Cookie", `session_id=${sessionId}`);
  if (init.body !== undefined && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }

  const response = await fetch(`${baseUrl}${path}`, { ...init, headers });
  const text = await response.text();
  let body: any = null;
  if (text) {
    try {
      body = JSON.parse(text);
    } catch {
      body = text;
    }
  }
  return { status: response.status, body, headers: response.headers };
}

describe("manual ticket visibility", () => {
  beforeAll(async () => {
    const [organization] = await db
      .insert(organizationsTable)
      .values({ name: `Ticket visibility test ${runId}`, clientsEnabled: true })
      .returning({ id: organizationsTable.id });
    organizationId = organization.id;

    const [admin] = await db
      .insert(usersTable)
      .values({
        name: "Visibility Test Admin",
        email: `visibility-admin-${runId}@example.test`,
        passwordHash: "not-used-in-test",
        role: "admin",
        organizationId,
        preferredLanguage: "it",
      })
      .returning({ id: usersTable.id });
    adminId = admin.id;

    const [mentionUser] = await db
      .insert(usersTable)
      .values({
        name: "Visibility Mention User",
        email: `visibility-mention-${runId}@example.test`,
        passwordHash: "not-used-in-test",
        role: "user",
        organizationId,
        preferredLanguage: "en",
      })
      .returning({ id: usersTable.id });
    mentionUserId = mentionUser.id;

    const [user] = await db
      .insert(usersTable)
      .values({
        name: "Visibility Test User",
        email: `visibility-user-${runId}@example.test`,
        passwordHash: "not-used-in-test",
        role: "user",
        organizationId,
        preferredLanguage: "it",
      })
      .returning({ id: usersTable.id });
    userId = user.id;

    const [otherOrganization] = await db
      .insert(organizationsTable)
      .values({ name: `Other ticket visibility test ${runId}` })
      .returning({ id: organizationsTable.id });
    otherOrganizationId = otherOrganization.id;

    const [otherAdmin] = await db
      .insert(usersTable)
      .values({
        name: "Other Visibility Test Admin",
        email: `other-visibility-admin-${runId}@example.test`,
        passwordHash: "not-used-in-test",
        role: "admin",
        organizationId: otherOrganizationId,
      })
      .returning({ id: usersTable.id });
    otherAdminId = otherAdmin.id;

    // Give the test user note access so a 404 proves ticket visibility rather
    // than the separate permission check in the notes router.
    const [notesGroup] = await db
      .insert(groupsTable)
      .values({
        name: `Visibility test notes ${runId}`,
        organizationId,
        permissions: JSON.stringify(["add_notes"]),
      })
      .returning({ id: groupsTable.id });
    notesGroupId = notesGroup.id;
    await db.insert(groupMembersTable).values({ groupId: notesGroupId, userId });
    await db.insert(groupMembersTable).values([
      { groupId: notesGroupId, userId: adminId },
      { groupId: notesGroupId, userId: mentionUserId },
    ]);

    adminSessionId = await createSession(adminId);
    userSessionId = await createSession(userId);
    mentionUserSessionId = await createSession(mentionUserId);
    otherAdminSessionId = await createSession(otherAdminId);

    server = createServer(app);
    await new Promise<void>((resolve, reject) => {
      server.once("error", reject);
      server.listen(0, "127.0.0.1", resolve);
    });
    const address = server.address();
    if (!address || typeof address === "string") {
      throw new Error("Test server did not expose an address");
    }
    baseUrl = `http://127.0.0.1:${address.port}`;
  });

  afterAll(async () => {
    if (server) {
      await new Promise<void>((resolve, reject) => {
        server.close((error) => (error ? reject(error) : resolve()));
      });
    }

    if (createdTicketIds.length > 0) {
      await db.delete(ticketsTable).where(inArray(ticketsTable.id, createdTicketIds));
    }
    if (createdClientIds.length > 0) {
      await db.delete(clientsTable).where(inArray(clientsTable.id, createdClientIds));
    }
    await db
      .delete(ticketStatusesTable)
      .where(inArray(ticketStatusesTable.organizationId, [organizationId, otherOrganizationId]));
    if (notesGroupId) {
      await db.delete(groupMembersTable).where(eq(groupMembersTable.groupId, notesGroupId));
      await db.delete(groupsTable).where(eq(groupsTable.id, notesGroupId));
    }
    if (privateAttachmentUploaded) {
      await objectStorageService.deleteObjectEntityByPath(privateAttachmentObjectPath);
    }
    await db
      .delete(sessionsTable)
      .where(inArray(sessionsTable.sessionId, [adminSessionId, userSessionId, mentionUserSessionId, otherAdminSessionId]));
    await db
      .delete(notificationsTable)
      .where(inArray(notificationsTable.userId, [adminId, userId, mentionUserId, otherAdminId]));
    await db.delete(usersTable).where(inArray(usersTable.id, [adminId, userId, mentionUserId, otherAdminId]));
    await db
      .delete(organizationsTable)
      .where(inArray(organizationsTable.id, [organizationId, otherOrganizationId]));
    await pool.end();
  });

  it("queues ticket and email-comment attachments for OneDrive sync after reassignment", async () => {
    const createResponse = await request("/api/tickets", adminSessionId, {
      method: "POST",
      body: JSON.stringify({
        title: `OneDrive reassignment ${runId}`,
        description: "Reassignment should resync all existing attachment records.",
        category: "Support",
        priority: "medium",
      }),
    });
    expect(createResponse.status).toBe(201);
    const ticketId = createResponse.body.id as number;
    createdTicketIds.push(ticketId);

    const [comment] = await db.insert(ticketCommentsTable).values({
      ticketId,
      authorId: adminId,
      commentText: "Email reply with an attachment",
    }).returning({ id: ticketCommentsTable.id });

    await db.insert(ticketAttachmentsTable).values([
      {
        ticketId,
        uploadedBy: adminId,
        objectPath: `/objects/${runId}/ticket-attachment.txt`,
        fileName: "ticket-attachment.txt",
        fileSize: 10,
        mimeType: "text/plain",
        oneDriveItemId: "previous-ticket-copy",
      },
      {
        ticketId,
        commentId: comment.id,
        uploadedBy: adminId,
        objectPath: `/objects/${runId}/email-comment-attachment.txt`,
        fileName: "email-comment-attachment.txt",
        fileSize: 10,
        mimeType: "text/plain",
        oneDriveItemId: "previous-email-copy",
      },
    ]);

    const reassignment = await request(`/api/tickets/${ticketId}`, adminSessionId, {
      method: "PATCH",
      body: JSON.stringify({ assignedTo: userId }),
    });
    expect(reassignment.status, JSON.stringify(reassignment.body)).toBe(200);
    expect(reassignment.body.assignedTo).toBe(userId);

    const attachments = await db.select({
      commentId: ticketAttachmentsTable.commentId,
      objectPath: ticketAttachmentsTable.objectPath,
      oneDriveItemId: ticketAttachmentsTable.oneDriveItemId,
    }).from(ticketAttachmentsTable).where(eq(ticketAttachmentsTable.ticketId, ticketId));
    expect(attachments).toHaveLength(2);
    expect(attachments).toEqual(expect.arrayContaining([
      expect.objectContaining({
        commentId: null,
        objectPath: `/objects/${runId}/ticket-attachment.txt`,
        oneDriveItemId: null,
      }),
      expect.objectContaining({
        commentId: comment.id,
        objectPath: `/objects/${runId}/email-comment-attachment.txt`,
        oneDriveItemId: null,
      }),
    ]));

    await db.delete(ticketsTable).where(eq(ticketsTable.id, ticketId));
    createdTicketIds.splice(createdTicketIds.indexOf(ticketId), 1);
  }, 60_000);

  it("persists private visibility and hides the ticket plus derived data from the team", async () => {
    const privateTitle = `Private manual ticket ${runId}`;
    const privateResponse = await request("/api/tickets", adminSessionId, {
      method: "POST",
      body: JSON.stringify({
        title: privateTitle,
        description: `Only administrators should see this ticket. @[Visibility Mention User]`,
        category: "Support",
        priority: "high",
        visibility: "admins",
      }),
    });
    expect(privateResponse.status).toBe(201);
    expect(privateResponse.body.visibility).toBe("admins");

    const privateTicketId = privateResponse.body.id as number;
    createdTicketIds.push(privateTicketId);
    const privateMentionNotifications = await db
      .select()
      .from(notificationsTable)
      .where(eq(notificationsTable.ticketId, privateTicketId));
    expect(privateMentionNotifications.some((notification) =>
      notification.userId === mentionUserId &&
      notification.notificationText.includes("mentioned you")
    )).toBe(false);
    const privateMentionSubscriptions = await db
      .select()
      .from(ticketSubscriptionsTable)
      .where(eq(ticketSubscriptionsTable.ticketId, privateTicketId));
    expect(privateMentionSubscriptions.some((subscription) => subscription.userId === mentionUserId)).toBe(false);

    const [storedPrivateTicket] = await db
      .select({ visibility: ticketsTable.visibility })
      .from(ticketsTable)
      .where(eq(ticketsTable.id, privateTicketId));
    expect(storedPrivateTicket?.visibility).toBe("admins");

    const [comment] = await db
      .insert(ticketCommentsTable)
      .values({
        ticketId: privateTicketId,
        authorId: adminId,
        commentText: "Private comment",
      })
      .returning({ id: ticketCommentsTable.id });
    await db.insert(ticketInternalNotesTable).values({
      ticketId: privateTicketId,
      authorId: adminId,
      noteText: "Private note",
    });
    await db.insert(ticketActivityLogsTable).values({
      ticketId: privateTicketId,
      userId: adminId,
      actionType: "test_private",
      actionDescription: "Private activity",
    });
    const [checklist] = await db
      .insert(ticketChecklistsTable)
      .values({ ticketId: privateTicketId, orgId: organizationId, title: "Private checklist" })
      .returning({ id: ticketChecklistsTable.id });
    await objectStorageService.uploadBuffer(
      `${runId}/private.txt`,
      Buffer.from("Private attachment"),
      "text/plain",
    );
    privateAttachmentUploaded = true;
    await db.insert(ticketAttachmentsTable).values({
      ticketId: privateTicketId,
      uploadedBy: adminId,
      objectPath: privateAttachmentObjectPath,
      fileName: "private.txt",
      fileSize: Buffer.byteLength("Private attachment"),
      mimeType: "text/plain",
    });

    const [privateNotification] = await db.insert(notificationsTable).values({
      userId,
      ticketId: privateTicketId,
      type: "ticket_commented",
      notificationText: privateTitle,
    }).returning({ id: notificationsTable.id });
    const listResponse = await request("/api/tickets", userSessionId);
    expect(listResponse.status).toBe(200);
    expect(listResponse.body).not.toEqual(
      expect.arrayContaining([expect.objectContaining({ id: privateTicketId })]),
    );

    for (const path of [
      `/api/tickets/${privateTicketId}`,
      `/api/tickets/${privateTicketId}/comments`,
      `/api/tickets/${privateTicketId}/notes`,
      `/api/tickets/${privateTicketId}/activity`,
      `/api/tickets/${privateTicketId}/attachments`,
      `/api/tickets/${privateTicketId}/checklists`,
    ]) {
      const response = await request(path, userSessionId);
      expect(response.status, path).toBe(404);
    }
    const privateUpdateResponse = await request(`/api/tickets/${privateTicketId}`, userSessionId, {
      method: "PATCH",
      body: JSON.stringify({ status: "in_progress", priority: "urgent" }),
    });
    expect(privateUpdateResponse.status).toBe(404);

    const directDownloadPath = `/api/storage/objects/${runId}/private.txt`;
    const userDownloadResponse = await request(directDownloadPath, userSessionId);
    expect(userDownloadResponse.status).toBe(403);
    const otherOrganizationDownloadResponse = await request(directDownloadPath, otherAdminSessionId);
    expect(otherOrganizationDownloadResponse.status).toBe(403);

    const searchResponse = await request(`/api/search?q=${encodeURIComponent(privateTitle)}`, userSessionId);
    expect(searchResponse.status).toBe(200);
    expect(searchResponse.body.tickets).toEqual([]);

    const notificationsResponse = await request("/api/notifications", userSessionId);
    expect(notificationsResponse.status).toBe(200);
    expect(notificationsResponse.body).not.toEqual(
      expect.arrayContaining([expect.objectContaining({ notificationText: privateTitle })]),
    );

    const [visibleNotification] = await db.insert(notificationsTable).values({
      userId,
      type: "system",
      notificationText: `Visible notification ${runId}`,
    }).returning({ id: notificationsTable.id });
    const singleReadResponse = await request(
      `/api/notifications/${visibleNotification.id}/read`,
      userSessionId,
      { method: "PATCH" },
    );
    expect(singleReadResponse.status).toBe(200);

    const [adminPrivateNotification] = await db.insert(notificationsTable).values({
      userId: adminId,
      ticketId: privateTicketId,
      type: "ticket_commented",
      notificationText: privateTitle,
    }).returning({ id: notificationsTable.id });
    const [adminOwnedNotification] = await db.insert(notificationsTable).values({
      userId: adminId,
      type: "system",
      notificationText: `Admin-owned notification ${runId}`,
    }).returning({ id: notificationsTable.id });
    const privateReadResponse = await request(
      `/api/notifications/${privateNotification.id}/read`,
      userSessionId,
      { method: "PATCH" },
    );
    expect(privateReadResponse.status).toBe(404);
    const markAllResponse = await request("/api/notifications/read-all", userSessionId, { method: "PATCH" });
    expect(markAllResponse.status).toBe(200);

    const adminNotificationsResponse = await request("/api/notifications", adminSessionId);
    expect(adminNotificationsResponse.status).toBe(200);
    expect(adminNotificationsResponse.body).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ id: adminPrivateNotification.id, notificationText: privateTitle }),
      ]),
    );
    const [privateNotificationAfterMarkAll] = await db
      .select({ isRead: notificationsTable.isRead })
      .from(notificationsTable)
      .where(eq(notificationsTable.id, privateNotification.id));
    expect(privateNotificationAfterMarkAll?.isRead).toBe(false);

    const ownershipResponse = await request(
      `/api/notifications/${adminOwnedNotification.id}/read`,
      userSessionId,
      { method: "PATCH" },
    );
    expect(ownershipResponse.status).toBe(404);

    const adminResponse = await request(`/api/tickets/${privateTicketId}`, adminSessionId);
    expect(adminResponse.status).toBe(200);
    expect(adminResponse.body.visibility).toBe("admins");

    const adminDownloadResponse = await request(directDownloadPath, adminSessionId);
    expect(adminDownloadResponse.status).toBe(200);
    expect(adminDownloadResponse.headers.get("cache-control")).toBe("no-store");
    expect(adminDownloadResponse.body).toBe("Private attachment");

    const publicResponse = await request("/api/tickets", adminSessionId, {
      method: "POST",
      body: JSON.stringify({
        title: `Organization manual ticket ${runId}`,
        description: "The default visibility is shared with the organization.",
        category: "Support",
        priority: "medium",
      }),
    });
    expect(publicResponse.status).toBe(201);
    const publicTicketId = publicResponse.body.id as number;
    createdTicketIds.push(publicTicketId);

    const [storedPublicTicket] = await db
      .select({ visibility: ticketsTable.visibility })
      .from(ticketsTable)
      .where(eq(ticketsTable.id, publicTicketId));
    expect(storedPublicTicket?.visibility).toBe("organization");

    const publicDetailResponse = await request(`/api/tickets/${publicTicketId}`, userSessionId);
    expect(publicDetailResponse.status).toBe(200);
    expect(publicDetailResponse.body.id).toBe(publicTicketId);
    expect(publicDetailResponse.body.visibility).toBe("organization");

    const selfAssignedResponse = await request("/api/tickets", userSessionId, {
      method: "POST",
      body: JSON.stringify({
        title: `Self-assigned manual ticket ${runId}`,
        description: "A collaborator can assign a new ticket to themselves.",
        category: "Support",
        priority: "medium",
        assignedTo: userId,
      }),
    });
    expect(selfAssignedResponse.status).toBe(201);
    expect(selfAssignedResponse.body.assignedTo).toBe(userId);
    createdTicketIds.push(selfAssignedResponse.body.id as number);

    const otherAssignedResponse = await request("/api/tickets", userSessionId, {
      method: "POST",
      body: JSON.stringify({
        title: `Unauthorized assignment ticket ${runId}`,
        description: "A collaborator cannot assign a new ticket to someone else.",
        category: "Support",
        priority: "medium",
        assignedTo: adminId,
      }),
    });
    expect(otherAssignedResponse.status).toBe(403);

    const dashboardResponse = await request("/api/stats/dashboard", userSessionId);
    expect(dashboardResponse.status).toBe(200);
    expect(dashboardResponse.body.totalTickets).toBe(2);

    const recentTicketsResponse = await request("/api/stats/recent-tickets", userSessionId);
    expect(recentTicketsResponse.status).toBe(200);
    expect(recentTicketsResponse.body).not.toEqual(
      expect.arrayContaining([expect.objectContaining({ id: privateTicketId })]),
    );

    const reportsResponse = await request("/api/stats/reports-all", userSessionId);
    expect(reportsResponse.status).toBe(200);
    expect(reportsResponse.body.dashboard.totalTickets).toBe(2);
  }, 60_000);

  it("records authorized main-field changes only after a successful ticket save", async () => {
    const initialTitle = `Audited ticket ${runId}`;
    const createResponse = await request("/api/tickets", adminSessionId, {
      method: "POST",
      body: JSON.stringify({
        title: initialTitle,
        description: "Ticket field history test.",
        category: "Support",
        priority: "medium",
      }),
    });
    expect(createResponse.status).toBe(201);
    const ticketId = createResponse.body.id as number;
    createdTicketIds.push(ticketId);

    const unauthorizedResponse = await request(`/api/tickets/${ticketId}`, userSessionId, {
      method: "PATCH",
      body: JSON.stringify({ title: "Unauthorized title change" }),
    });
    expect(unauthorizedResponse.status).toBe(403);
    const afterUnauthorized = await db.select({ actionType: ticketActivityLogsTable.actionType })
      .from(ticketActivityLogsTable)
      .where(eq(ticketActivityLogsTable.ticketId, ticketId));
    expect(afterUnauthorized.map((entry) => entry.actionType)).not.toEqual(
      expect.arrayContaining([
        "ticket_field_title_changed",
        "ticket_field_priority_changed",
        "ticket_field_client_changed",
        "ticket_field_assignee_changed",
      ]),
    );

    const [client] = await db.insert(clientsTable).values({
      organizationId,
      name: `History client ${runId}`,
    }).returning({ id: clientsTable.id, name: clientsTable.name });
    createdClientIds.push(client.id);

    const updateResponse = await request(`/api/tickets/${ticketId}`, adminSessionId, {
      method: "PATCH",
      body: JSON.stringify({
        title: `Updated audited ticket ${runId}`,
        priority: "urgent",
        clientId: client.id,
        assignedTo: userId,
      }),
    });
    expect(updateResponse.status).toBe(200);

    const historyResponse = await request(`/api/tickets/${ticketId}/activity`, adminSessionId);
    expect(historyResponse.status).toBe(200);
    const fieldChanges = historyResponse.body.filter((entry: { actionType: string }) =>
      entry.actionType.startsWith("ticket_field_") ||
      ["priority_changed", "assigned", "reassigned", "unassigned"].includes(entry.actionType),
    );
    expect(fieldChanges).toHaveLength(4);
    expect(fieldChanges.map((entry: { actionType: string }) => entry.actionType)).toEqual(
      expect.arrayContaining([
        "ticket_field_title_changed",
        "ticket_field_client_changed",
        "priority_changed",
        "assigned",
      ]),
    );
    for (const entry of fieldChanges) {
      expect(entry.user).toEqual(expect.objectContaining({ id: adminId, name: "Visibility Test Admin" }));
      expect(Number.isNaN(Date.parse(entry.createdAt))).toBe(false);
    }
    const titleChange = fieldChanges.find((entry: { actionType: string }) =>
      entry.actionType === "ticket_field_title_changed",
    );
    expect(titleChange.actionDescription).toContain(initialTitle);
    expect(titleChange.actionDescription).toContain(`Updated audited ticket ${runId}`);
    expect(fieldChanges.find((entry: { actionType: string }) =>
      entry.actionType === "priority_changed",
    )?.actionDescription).toContain("Media");
    expect(fieldChanges.find((entry: { actionType: string }) =>
      entry.actionType === "ticket_field_client_changed",
    )?.actionDescription).toContain(client.name);
    expect(fieldChanges.find((entry: { actionType: string }) =>
      entry.actionType === "assigned",
    )?.actionDescription).toContain("Visibility Test User");

    const failedSaveResponse = await request(`/api/tickets/${ticketId}`, adminSessionId, {
      method: "PATCH",
      body: JSON.stringify({ title: "Must not be saved", clientId: -999 }),
    });
    expect(failedSaveResponse.status).toBe(400);
    const afterFailedSave = await db.select({
      actionType: ticketActivityLogsTable.actionType,
      actionDescription: ticketActivityLogsTable.actionDescription,
    }).from(ticketActivityLogsTable)
      .where(eq(ticketActivityLogsTable.ticketId, ticketId));
    expect(afterFailedSave.filter((entry) =>
      entry.actionType.startsWith("ticket_field_") ||
      ["priority_changed", "assigned", "reassigned", "unassigned"].includes(entry.actionType),
    )).toHaveLength(4);
    const [storedTicket] = await db.select({ title: ticketsTable.title })
      .from(ticketsTable)
      .where(eq(ticketsTable.id, ticketId));
    expect(storedTicket?.title).toBe(`Updated audited ticket ${runId}`);
  }, 60_000);

  it("lets visible non-admins associate a client without editing other ticket or client fields", async () => {
    const [client] = await db.insert(clientsTable).values({
      organizationId,
      name: `Collaborator association client ${runId}`,
      email: `saved-${runId}@example.test`,
    }).returning({ id: clientsTable.id, name: clientsTable.name });
    createdClientIds.push(client.id);
    const associationTestTicketIds: number[] = [];
    const associationTestClientIds: number[] = [client.id];

    const [otherOrganizationClient] = await db.insert(clientsTable).values({
      organizationId: otherOrganizationId,
      name: `Other organization client ${runId}`,
    }).returning({ id: clientsTable.id });
    createdClientIds.push(otherOrganizationClient.id);
    associationTestClientIds.push(otherOrganizationClient.id);

    async function createTicket(title: string, visibility: "organization" | "admins" = "organization") {
      const response = await request("/api/tickets", adminSessionId, {
        method: "POST",
        body: JSON.stringify({
          title: `${title} ${runId}`,
          description: "Client association authorization test.",
          category: "Support",
          priority: "medium",
          visibility,
        }),
      });
      expect(response.status, JSON.stringify(response.body)).toBe(201);
      const ticketId = response.body.id as number;
      createdTicketIds.push(ticketId);
      associationTestTicketIds.push(ticketId);
      return ticketId;
    }

    const associationTicketId = await createTicket("Collaborator association");
    const originalTitle = `Collaborator association ${runId}`;
    const allowedResponse = await request(`/api/tickets/${associationTicketId}`, userSessionId, {
      method: "PATCH",
      body: JSON.stringify({ clientId: client.id }),
    });
    expect(allowedResponse.status, JSON.stringify(allowedResponse.body)).toBe(200);
    expect(allowedResponse.body).toEqual(expect.objectContaining({ clientId: client.id }));

    const [associatedTicket] = await db.select({
      clientId: ticketsTable.clientId,
      title: ticketsTable.title,
      status: ticketsTable.status,
    }).from(ticketsTable).where(eq(ticketsTable.id, associationTicketId));
    expect(associatedTicket).toEqual({
      clientId: client.id,
      title: originalTitle,
      status: "open",
    });

    const inboundAssociationTicketId = await createTicket("Inbound collaborator association");
    await db.update(ticketsTable)
      .set({
        emailMessageId: `<inbound-association-${runId}@example.test>`,
        resource: `forwarder-${runId}@forwarding.example`,
        emailOriginalSender: `customer-${runId}@example.test`,
        emailClientAssociationForwarded: true,
      })
      .where(eq(ticketsTable.id, inboundAssociationTicketId));
    const inboundDetailResponse = await request(
      `/api/tickets/${inboundAssociationTicketId}`,
      userSessionId,
    );
    expect(inboundDetailResponse.status).toBe(200);
    expect(inboundDetailResponse.body.clientAssociationEmail)
      .toBe(`customer-${runId}@example.test`);
    const inboundAssociationResponse = await request(
      `/api/tickets/${inboundAssociationTicketId}`,
      userSessionId,
      {
        method: "PATCH",
        body: JSON.stringify({ clientId: client.id, addSenderEmailToClient: true }),
      },
    );
    expect(inboundAssociationResponse.status, JSON.stringify(inboundAssociationResponse.body)).toBe(200);
    const [inboundAssociatedTicket] = await db.select({
      clientId: ticketsTable.clientId,
      title: ticketsTable.title,
    }).from(ticketsTable).where(eq(ticketsTable.id, inboundAssociationTicketId));
    expect(inboundAssociatedTicket).toEqual({
      clientId: client.id,
      title: `${client.name} — Inbound collaborator association ${runId}`,
    });
    const [savedClientEmail] = await db.select({ email: clientsTable.email })
      .from(clientsTable).where(eq(clientsTable.id, client.id));
    expect(savedClientEmail?.email).toBe(
      `saved-${runId}@example.test; customer-${runId}@example.test`,
    );
    expect(savedClientEmail?.email).not.toContain(`forwarder-${runId}@forwarding.example`);

    const [selfForwardClient] = await db.insert(clientsTable).values({
      organizationId,
      name: `Self-forwarded invitation client ${runId}`,
    }).returning({ id: clientsTable.id, name: clientsTable.name });
    createdClientIds.push(selfForwardClient.id);
    associationTestClientIds.push(selfForwardClient.id);

    const selfForwardTicketId = await createTicket("Self-forwarded invitation");
    const selfForwardSender = `inviter-${runId}@forwarding.example`;
    const selfForwardRecipient = `invitee-${runId}@example.test`;
    await db.update(ticketsTable)
      .set({
        description: [
          "Ti inoltro l'invito che avevo inviato.",
          "",
          "---------- Messaggio inoltrato ---------",
          `Da: ${selfForwardSender}`,
          "Inviato: martedì 24 novembre 2026 09:15",
          `A: ${selfForwardRecipient}`,
          "Oggetto: Invito",
          "",
          "Il tuo account è pronto.",
        ].join("\n"),
        emailMessageId: `<self-forward-${runId}@example.test>`,
        resource: selfForwardSender,
        emailOriginalSender: selfForwardSender,
        emailOriginalRecipient: selfForwardRecipient,
        emailClientAssociationForwarded: true,
      })
      .where(eq(ticketsTable.id, selfForwardTicketId));
    const selfForwardDetailResponse = await request(
      `/api/tickets/${selfForwardTicketId}`,
      userSessionId,
    );
    expect(selfForwardDetailResponse.status).toBe(200);
    expect(selfForwardDetailResponse.body.clientAssociationEmail).toBe(selfForwardRecipient);
    const selfForwardAssociationResponse = await request(
      `/api/tickets/${selfForwardTicketId}`,
      userSessionId,
      {
        method: "PATCH",
        body: JSON.stringify({ clientId: selfForwardClient.id, addSenderEmailToClient: true }),
      },
    );
    expect(selfForwardAssociationResponse.status, JSON.stringify(selfForwardAssociationResponse.body)).toBe(200);
    const [clientAfterSelfForward] = await db.select({ email: clientsTable.email })
      .from(clientsTable).where(eq(clientsTable.id, selfForwardClient.id));
    expect(clientAfterSelfForward?.email).toBe(selfForwardRecipient);
    expect(clientAfterSelfForward?.email).not.toContain(selfForwardSender);

    const replaceResponse = await request(`/api/tickets/${associationTicketId}`, userSessionId, {
      method: "PATCH",
      body: JSON.stringify({ clientId: otherOrganizationClient.id }),
    });
    expect(replaceResponse.status).toBe(409);
    const removeResponse = await request(`/api/tickets/${associationTicketId}`, userSessionId, {
      method: "PATCH",
      body: JSON.stringify({ clientId: null }),
    });
    expect(removeResponse.status).toBe(403);

    const crossOrganizationTicketId = await createTicket("Cross-organization association");
    const crossOrganizationResponse = await request(`/api/tickets/${crossOrganizationTicketId}`, userSessionId, {
      method: "PATCH",
      body: JSON.stringify({ clientId: otherOrganizationClient.id }),
    });
    expect(crossOrganizationResponse.status).toBe(400);

    const mixedUpdateTicketId = await createTicket("Mixed association update");
    const mixedUpdateResponse = await request(`/api/tickets/${mixedUpdateTicketId}`, userSessionId, {
      method: "PATCH",
      body: JSON.stringify({
        clientId: client.id,
        title: "This title must not be saved",
        status: "in_progress",
      }),
    });
    expect(mixedUpdateResponse.status).toBe(403);
    const [unchangedMixedTicket] = await db.select({
      clientId: ticketsTable.clientId,
      title: ticketsTable.title,
      status: ticketsTable.status,
    }).from(ticketsTable).where(eq(ticketsTable.id, mixedUpdateTicketId));
    expect(unchangedMixedTicket).toEqual({
      clientId: null,
      title: `Mixed association update ${runId}`,
      status: "open",
    });

    const emailProfileUpdateResponse = await request(`/api/tickets/${mixedUpdateTicketId}`, userSessionId, {
      method: "PATCH",
      body: JSON.stringify({ clientId: client.id, addSenderEmailToClient: true }),
    });
    expect(emailProfileUpdateResponse.status).toBe(400);
    const [unchangedClient] = await db.select({ email: clientsTable.email })
      .from(clientsTable).where(eq(clientsTable.id, client.id));
    expect(unchangedClient?.email).toBe(
      `saved-${runId}@example.test; customer-${runId}@example.test`,
    );

    const privateTicketId = await createTicket("Private association", "admins");
    const privateResponse = await request(`/api/tickets/${privateTicketId}`, userSessionId, {
      method: "PATCH",
      body: JSON.stringify({ clientId: client.id }),
    });
    expect(privateResponse.status).toBe(404);
    const privateResolutionResponse = await request(`/api/tickets/${privateTicketId}`, userSessionId, {
      method: "PATCH",
      body: JSON.stringify({ resolutionNote: "Unauthorized note change" }),
    });
    expect(privateResolutionResponse.status).toBe(404);

    await db.update(organizationsTable)
      .set({ clientsEnabled: false })
      .where(eq(organizationsTable.id, organizationId));
    const disabledFeatureTicketId = await createTicket("Disabled feature association");
    const disabledFeatureResponse = await request(
      `/api/tickets/${disabledFeatureTicketId}`,
      userSessionId,
      { method: "PATCH", body: JSON.stringify({ clientId: client.id }) },
    );
    expect(disabledFeatureResponse.status).toBe(403);
    await db.update(organizationsTable)
      .set({ clientsEnabled: true })
      .where(eq(organizationsTable.id, organizationId));

    await db.delete(ticketsTable).where(inArray(ticketsTable.id, associationTestTicketIds));
    await db.delete(clientsTable).where(inArray(clientsTable.id, associationTestClientIds));
    for (const ticketId of associationTestTicketIds) {
      const index = createdTicketIds.indexOf(ticketId);
      if (index !== -1) createdTicketIds.splice(index, 1);
    }
    for (const clientId of associationTestClientIds) {
      const index = createdClientIds.indexOf(clientId);
      if (index !== -1) createdClientIds.splice(index, 1);
    }
  }, 60_000);

  it("lets a non-assignee without status group permission change status and priority only", async () => {
    const createResponse = await request("/api/tickets", adminSessionId, {
      method: "POST",
      body: JSON.stringify({
        title: `Status and priority access ${runId}`,
        description: "Only status and priority should be editable by any visible user.",
        category: "Support",
        priority: "medium",
      }),
    });
    expect(createResponse.status).toBe(201);
    const ticketId = createResponse.body.id as number;
    createdTicketIds.push(ticketId);

    // The ordinary test user is not the creator or assignee and only has add_notes
    // permission through their group, not change_status.
    const statusAndPriorityResponse = await request(`/api/tickets/${ticketId}`, userSessionId, {
      method: "PATCH",
      body: JSON.stringify({ status: "in_progress", priority: "urgent" }),
    });
    expect(statusAndPriorityResponse.status).toBe(200);
    expect(statusAndPriorityResponse.body).toEqual(
      expect.objectContaining({ status: "in_progress", priority: "urgent" }),
    );

    const [storedTicket] = await db
      .select({ title: ticketsTable.title, status: ticketsTable.status, priority: ticketsTable.priority })
      .from(ticketsTable)
      .where(eq(ticketsTable.id, ticketId));
    expect(storedTicket).toEqual({
      title: `Status and priority access ${runId}`,
      status: "in_progress",
      priority: "urgent",
    });

    const activity = await db
      .select({ actionType: ticketActivityLogsTable.actionType })
      .from(ticketActivityLogsTable)
      .where(eq(ticketActivityLogsTable.ticketId, ticketId));
    expect(activity.map((entry) => entry.actionType)).toEqual(
      expect.arrayContaining(["status_changed", "priority_changed"]),
    );

    const configuredStatuses = await db
      .select({ key: ticketStatusesTable.key, isClosed: ticketStatusesTable.isClosed })
      .from(ticketStatusesTable)
      .where(eq(ticketStatusesTable.organizationId, organizationId));
    const closeStatus = configuredStatuses.find((status) => status.isClosed)?.key ?? "resolved";
    const resolutionResponse = await request(`/api/tickets/${ticketId}`, userSessionId, {
      method: "PATCH",
      body: JSON.stringify({ status: closeStatus, resolutionNote: "Risolto dal collaboratore" }),
    });
    expect(resolutionResponse.status).toBe(200);
    expect(resolutionResponse.body).toEqual(
      expect.objectContaining({
        status: closeStatus,
        resolutionNote: "Risolto dal collaboratore",
        resolutionNoteAuthorName: "Visibility Test User",
      }),
    );
    expect(Number.isFinite(Date.parse(resolutionResponse.body.resolutionNoteAt))).toBe(true);
    const [storedResolution] = await db
      .select({
        resolutionNoteBy: ticketsTable.resolutionNoteBy,
        resolutionNoteAt: ticketsTable.resolutionNoteAt,
      })
      .from(ticketsTable)
      .where(eq(ticketsTable.id, ticketId));
    expect(storedResolution.resolutionNoteBy).toBe(userId);
    expect(storedResolution.resolutionNoteAt).toBeInstanceOf(Date);
    const [solutionComments] = await db
      .select({ count: sql<number>`count(*)` })
      .from(ticketCommentsTable)
      .where(eq(ticketCommentsTable.ticketId, ticketId));
    expect(Number(solutionComments.count)).toBe(0);

    const resolutionDetail = await request(`/api/tickets/${ticketId}`, userSessionId);
    expect(resolutionDetail.status).toBe(200);
    expect(resolutionDetail.body).toEqual(expect.objectContaining({
      resolutionNote: "Risolto dal collaboratore",
      resolutionNoteAuthorName: "Visibility Test User",
      resolutionNoteAt: resolutionResponse.body.resolutionNoteAt,
    }));

    const resolutionNoteUpdate = await request(`/api/tickets/${ticketId}`, userSessionId, {
      method: "PATCH",
      body: JSON.stringify({ resolutionNote: "Soluzione aggiornata dopo la chiusura" }),
    });
    expect(resolutionNoteUpdate.status).toBe(200);
    expect(resolutionNoteUpdate.body).toEqual(
      expect.objectContaining({
        status: closeStatus,
        resolutionNote: "Soluzione aggiornata dopo la chiusura",
      }),
    );
    const [updatedClosedTicket] = await db
      .select({
        title: ticketsTable.title,
        status: ticketsTable.status,
        priority: ticketsTable.priority,
        resolutionNote: ticketsTable.resolutionNote,
      })
      .from(ticketsTable)
      .where(eq(ticketsTable.id, ticketId));
    expect(updatedClosedTicket).toEqual({
      title: `Status and priority access ${runId}`,
      status: closeStatus,
      priority: "urgent",
      resolutionNote: "Soluzione aggiornata dopo la chiusura",
    });

    const unauthorizedMixedUpdate = await request(`/api/tickets/${ticketId}`, userSessionId, {
      method: "PATCH",
      body: JSON.stringify({ status: "in_progress", title: "Unauthorized title change" }),
    });
    expect(unauthorizedMixedUpdate.status).toBe(403);

    const [unchangedTicket] = await db
      .select({ title: ticketsTable.title, status: ticketsTable.status, priority: ticketsTable.priority })
      .from(ticketsTable)
      .where(eq(ticketsTable.id, ticketId));
    expect(unchangedTicket).toEqual({
      title: `Status and priority access ${runId}`,
      status: closeStatus,
      priority: "urgent",
    });
  }, 60_000);

  it("returns only current recent activity with a safe missing-author fallback", async () => {
    async function createTicket(title: string): Promise<number> {
      const response = await request("/api/tickets", adminSessionId, {
        method: "POST",
        body: JSON.stringify({
          title: `${title} ${runId}`,
          description: "Recent activity contract test.",
          category: "Support",
          priority: "medium",
        }),
      });
      expect(response.status).toBe(201);
      const ticketId = response.body.id as number;
      createdTicketIds.push(ticketId);
      await db.delete(ticketActivityLogsTable).where(eq(ticketActivityLogsTable.ticketId, ticketId));
      return ticketId;
    }

    const noLogTicketId = await createTicket("Recent activity without log");
    const staleLogTicketId = await createTicket("Recent activity with stale log");
    const unavailableAuthorTicketId = await createTicket("Recent activity with unavailable author");
    const staleUpdatedAt = new Date(Date.now() - 10_000);
    const staleCreatedAt = new Date(Date.now() - 60_000);
    const currentAt = new Date();

    await db.update(ticketsTable)
      .set({ updatedAt: staleUpdatedAt })
      .where(eq(ticketsTable.id, staleLogTicketId));
    await db.insert(ticketActivityLogsTable).values({
      ticketId: staleLogTicketId,
      userId: adminId,
      actionType: "status_changed",
      actionDescription: "Old status update",
      createdAt: staleCreatedAt,
    });

    await db.update(ticketsTable)
      .set({ updatedAt: currentAt })
      .where(eq(ticketsTable.id, unavailableAuthorTicketId));
    await db.insert(ticketActivityLogsTable).values({
      ticketId: unavailableAuthorTicketId,
      userId: otherAdminId,
      actionType: "status_changed",
      actionDescription: "Current status update with an author outside this organization",
      createdAt: currentAt,
    });

    const response = await request("/api/stats/recent-tickets", userSessionId);
    expect(response.status).toBe(200);
    const recentById = new Map(response.body.map((ticket: any) => [ticket.id, ticket]));
    expect(recentById.get(noLogTicketId)).toEqual(
      expect.objectContaining({ latestActivity: null }),
    );
    expect(recentById.get(staleLogTicketId)).toEqual(
      expect.objectContaining({ latestActivity: null }),
    );
    expect(recentById.get(unavailableAuthorTicketId)).toEqual(
      expect.objectContaining({
        latestActivity: expect.objectContaining({
          actionType: "status_changed",
          actorName: null,
        }),
      }),
    );
  }, 60_000);

  it("filters recurring source tickets separately from future scheduled clones", async () => {
    const recurringResponse = await request("/api/tickets", adminSessionId, {
      method: "POST",
      body: JSON.stringify({
        title: `Recurring source ${runId}`,
        description: "This source ticket has a recurrence rule.",
        category: "Support",
        priority: "medium",
        recurrenceRule: { frequency: "weekly", interval: 1 },
      }),
    });
    expect(recurringResponse.status).toBe(201);
    const recurringTicketId = recurringResponse.body.id as number;
    createdTicketIds.push(recurringTicketId);

    const regularResponse = await request("/api/tickets", adminSessionId, {
      method: "POST",
      body: JSON.stringify({
        title: `Regular ticket ${runId}`,
        description: "This ticket is not recurring.",
        category: "Support",
        priority: "medium",
      }),
    });
    expect(regularResponse.status).toBe(201);
    const regularTicketId = regularResponse.body.id as number;
    createdTicketIds.push(regularTicketId);

    const scheduledCloneResponse = await request(
      `/api/tickets/${recurringTicketId}/clone`,
      adminSessionId,
      {
        method: "POST",
        body: JSON.stringify({
          scheduledAt: new Date(Date.now() + 48 * 60 * 60 * 1000).toISOString(),
        }),
      },
    );
    expect(scheduledCloneResponse.status).toBe(201);
    const scheduledCloneId = scheduledCloneResponse.body.id as number;
    createdTicketIds.push(scheduledCloneId);

    const recurringList = await request("/api/tickets?recurring=true", adminSessionId);
    expect(recurringList.status).toBe(200);
    const recurringIds = new Set(recurringList.body.map((ticket: { id: number }) => ticket.id));
    expect(recurringIds.has(recurringTicketId)).toBe(true);
    expect(recurringIds.has(regularTicketId)).toBe(false);
    expect(recurringIds.has(scheduledCloneId)).toBe(false);
    expect(
      recurringList.body.find((ticket: { id: number }) => ticket.id === recurringTicketId)?.recurrence,
    ).toBe(true);

    const defaultList = await request("/api/tickets", adminSessionId);
    expect(defaultList.status).toBe(200);
    const defaultIds = new Set(defaultList.body.map((ticket: { id: number }) => ticket.id));
    expect(defaultIds.has(recurringTicketId)).toBe(true);
    expect(defaultIds.has(regularTicketId)).toBe(true);
    expect(defaultIds.has(scheduledCloneId)).toBe(false);

    const scheduledList = await request("/api/tickets?scheduled=true", adminSessionId);
    expect(scheduledList.status).toBe(200);
    const scheduledIds = new Set(scheduledList.body.map((ticket: { id: number }) => ticket.id));
    expect(scheduledIds.has(scheduledCloneId)).toBe(true);
    expect(scheduledIds.has(recurringTicketId)).toBe(false);
    expect(scheduledIds.has(regularTicketId)).toBe(false);
  }, 60_000);

  it("notifies ticket openers and users tagged in comments", async () => {
    const ownerTicketResponse = await request("/api/tickets", userSessionId, {
      method: "POST",
      body: JSON.stringify({
        title: `Comment notification owner ${runId}`,
        description: "The ticket opener should receive comment notifications.",
        category: "Support",
        priority: "medium",
      }),
    });
    expect(ownerTicketResponse.status).toBe(201);
    const ownerTicketId = ownerTicketResponse.body.id as number;
    createdTicketIds.push(ownerTicketId);

    const beforeCommentSubscriptions = await db
      .select()
      .from(ticketSubscriptionsTable)
      .where(eq(ticketSubscriptionsTable.ticketId, ownerTicketId));
    expect(beforeCommentSubscriptions.some((subscription) => subscription.userId === userId)).toBe(false);

    const ownerCommentResponse = await request(`/api/tickets/${ownerTicketId}/comments`, adminSessionId, {
      method: "POST",
      body: JSON.stringify({ commentText: `Owner notification ${runId}` }),
    });
    expect(ownerCommentResponse.status).toBe(201);

    const ownerNotifications = await db
      .select()
      .from(notificationsTable)
      .where(eq(notificationsTable.ticketId, ownerTicketId));
    expect(ownerNotifications).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          userId,
          type: "ticket_commented",
          notificationText: expect.stringContaining("ha commentato"),
        }),
      ]),
    );

    const ownerNotificationList = await request("/api/notifications", userSessionId);
    expect(ownerNotificationList.status).toBe(200);
    expect(ownerNotificationList.body).toEqual(
      expect.arrayContaining([expect.objectContaining({ ticketId: ownerTicketId, type: "ticket_commented" })]),
    );

    const mentionTicketResponse = await request("/api/tickets", adminSessionId, {
      method: "POST",
      body: JSON.stringify({
        title: `Comment notification mention ${runId}`,
        description: "A tagged user should receive a targeted notification.",
        category: "Support",
        priority: "medium",
      }),
    });
    expect(mentionTicketResponse.status).toBe(201);
    const mentionTicketId = mentionTicketResponse.body.id as number;
    createdTicketIds.push(mentionTicketId);

    const mentionCommentResponse = await request(`/api/tickets/${mentionTicketId}/comments`, userSessionId, {
      method: "POST",
      body: JSON.stringify({ commentText: `@[Visibility Mention User] ${runId}` }),
    });
    expect(mentionCommentResponse.status).toBe(201);

    const mentionNotifications = await db
      .select()
      .from(notificationsTable)
      .where(eq(notificationsTable.ticketId, mentionTicketId));
    expect(mentionNotifications.filter((notification) =>
      notification.userId === mentionUserId &&
      notification.type === "ticket_commented" &&
      notification.notificationText.includes("mentioned you")
    )).toHaveLength(1);

    const groupTicketResponse = await request("/api/tickets", adminSessionId, {
      method: "POST",
      body: JSON.stringify({
        title: `Comment notification group ${runId}`,
        description: "Members of a tagged group should receive notifications.",
        category: "Support",
        priority: "medium",
      }),
    });
    expect(groupTicketResponse.status).toBe(201);
    const groupTicketId = groupTicketResponse.body.id as number;
    createdTicketIds.push(groupTicketId);

    const groupCommentResponse = await request(`/api/tickets/${groupTicketId}/comments`, userSessionId, {
      method: "POST",
      body: JSON.stringify({ commentText: `@[Visibility test notes ${runId}] ${runId}` }),
    });
    expect(groupCommentResponse.status).toBe(201);

    const groupNotifications = await db
      .select()
      .from(notificationsTable)
      .where(eq(notificationsTable.ticketId, groupTicketId));
    expect(groupNotifications.filter((notification) =>
      notification.userId === adminId &&
      notification.type === "ticket_commented" &&
      notification.notificationText.includes("menzionato il gruppo")
    )).toHaveLength(1);
    expect(groupNotifications.filter((notification) =>
      notification.userId === mentionUserId &&
      notification.type === "ticket_commented" &&
      notification.notificationText.includes("mentioned the group")
    )).toHaveLength(1);
  }, 60_000);

  it("notifies description mentions on creation once per person and subscribes them", async () => {
    const description =
      `@[Visibility Mention User] @[Visibility test notes ${runId}] @[Other Visibility Test Admin]`;
    const created = await request("/api/tickets", adminSessionId, {
      method: "POST",
      body: JSON.stringify({
        title: `Description mentions ${runId}`,
        description,
        category: "Support",
        priority: "medium",
      }),
    });
    expect(created.status).toBe(201);
    const ticketId = created.body.id as number;
    createdTicketIds.push(ticketId);

    const notifications = await db.select().from(notificationsTable)
      .where(eq(notificationsTable.ticketId, ticketId));
    const recipientNotifications = notifications.filter((notification) => notification.userId === mentionUserId);
    expect(recipientNotifications).toHaveLength(1);
    expect(recipientNotifications[0]?.notificationText).toContain("mentioned you");
    expect(notifications.some((notification) => notification.userId === otherAdminId)).toBe(false);

    const subscriptions = await db.select().from(ticketSubscriptionsTable)
      .where(eq(ticketSubscriptionsTable.ticketId, ticketId));
    expect(subscriptions.some((subscription) => subscription.userId === mentionUserId)).toBe(true);
    expect(subscriptions.some((subscription) => subscription.userId === adminId)).toBe(false);
    expect(subscriptions.some((subscription) => subscription.userId === otherAdminId)).toBe(false);

    const unrelatedUpdate = await request(`/api/tickets/${ticketId}`, adminSessionId, {
      method: "PATCH",
      body: JSON.stringify({ title: `Renamed description mentions ${runId}` }),
    });
    expect(unrelatedUpdate.status).toBe(200);
    const afterUnrelatedUpdate = await db.select().from(notificationsTable)
      .where(eq(notificationsTable.ticketId, ticketId));
    expect(afterUnrelatedUpdate.filter((notification) => notification.userId === mentionUserId))
      .toHaveLength(1);
  }, 60_000);

  it("notifies a user when their mention is newly added to an existing description", async () => {
    const created = await request("/api/tickets", adminSessionId, {
      method: "POST",
      body: JSON.stringify({
        title: `Add description mention ${runId}`,
        description: "No one is mentioned yet.",
        category: "Support",
        priority: "medium",
      }),
    });
    expect(created.status).toBe(201);
    const ticketId = created.body.id as number;
    createdTicketIds.push(ticketId);

    const updated = await request(`/api/tickets/${ticketId}`, adminSessionId, {
      method: "PATCH",
      body: JSON.stringify({ description: `Please review this. @[Visibility Mention User]` }),
    });
    expect(updated.status).toBe(200);
    const notifications = await db.select().from(notificationsTable)
      .where(eq(notificationsTable.ticketId, ticketId));
    expect(notifications.filter((notification) =>
      notification.userId === mentionUserId && notification.notificationText.includes("mentioned you")
    )).toHaveLength(1);

    const subscriptions = await db.select().from(ticketSubscriptionsTable)
      .where(eq(ticketSubscriptionsTable.ticketId, ticketId));
    expect(subscriptions.some((subscription) => subscription.userId === mentionUserId)).toBe(true);
  }, 60_000);

  it("measures ticket detail and secondary requests with client management disabled", async () => {
    const created = await request("/api/tickets", adminSessionId, {
      method: "POST",
      body: JSON.stringify({
        title: `Ticket detail benchmark ${runId}`,
        description: "Synthetic ticket for detail-screen timing.",
        category: "Support",
        priority: "medium",
      }),
    });
    expect(created.status).toBe(201);
    const ticketId = created.body.id as number;
    createdTicketIds.push(ticketId);

    const benchmarkComments = await db.insert(ticketCommentsTable).values(Array.from({ length: 12 }, (_, index) => ({
      ticketId,
      authorId: index % 2 === 0 ? adminId : userId,
      commentText: `Mobile benchmark comment ${index + 1}: ${"Ticket details and follow-up information. ".repeat(3)}`,
    }))).returning({ id: ticketCommentsTable.id });
    await db.insert(commentReactionsTable).values({
      commentId: benchmarkComments[0]!.id,
      userId: adminId,
      emoji: "👍",
    });
    await db.insert(ticketActivityLogsTable).values(Array.from({ length: 18 }, (_, index) => ({
      ticketId,
      userId: index % 2 === 0 ? adminId : userId,
      actionType: "ticket_field_title_changed",
      actionDescription: `Activity entry ${index + 1}: title updated with representative ticket history.`,
    })));
    const benchmarkChecklists = await db.insert(ticketChecklistsTable).values(
      Array.from({ length: 3 }, (_, index) => ({
        ticketId,
        orgId: organizationId,
        title: `Mobile benchmark checklist ${index + 1}`,
        position: index,
      })),
    ).returning({ id: ticketChecklistsTable.id });
    await db.insert(ticketChecklistItemsTable).values(benchmarkChecklists.flatMap((checklist, checklistIndex) =>
      Array.from({ length: 8 }, (_, itemIndex) => ({
        checklistId: checklist.id,
        orgId: organizationId,
        text: `Checklist ${checklistIndex + 1}, step ${itemIndex + 1}: confirm the recorded task.`,
        position: itemIndex,
        checked: itemIndex % 3 === 0,
        checkedById: itemIndex % 3 === 0 ? adminId : null,
      })),
    ));

    await db.update(organizationsTable)
      .set({ clientsEnabled: false })
      .where(eq(organizationsTable.id, organizationId));
    try {
      const measure = async (path: string) => {
        const startedAt = performance.now();
        const response = await request(path, adminSessionId);
        return { ...response, durationMs: performance.now() - startedAt };
      };
      const measureMobile = async (path: string) => {
        const delay = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
        const startedAt = performance.now();
        await delay(50);
        const response = await request(path, adminSessionId);
        const responseBytes = Buffer.byteLength(JSON.stringify(response.body ?? ""));
        await delay(50 + (responseBytes * 8 / 5_000_000) * 1_000);
        return { ...response, responseBytes, durationMs: performance.now() - startedAt };
      };
      const detailPath = `/api/tickets/${ticketId}`;
      await measure(detailPath);
      const detailSamples = [];
      for (let sample = 0; sample < 3; sample++) {
        detailSamples.push(await measure(detailPath));
      }
      const detail = detailSamples.at(-1)!;
      const detailMedian = [...detailSamples]
        .sort((a, b) => a.durationMs - b.durationMs)[1]!.durationMs;
      const secondaryPaths = {
        comments: `/api/tickets/${ticketId}/comments`,
        activity: `/api/tickets/${ticketId}/activity`,
        checklists: `/api/tickets/${ticketId}/checklists`,
      };
      await Promise.all(Object.values(secondaryPaths).map(measureMobile));
      const secondarySamples = await Promise.all(Array.from({ length: 3 }, () =>
        Promise.all(Object.values(secondaryPaths).map(measureMobile)),
      ));
      const secondaryStats = Object.entries(secondaryPaths).map(([name], index) => {
        const samples = secondarySamples.map((batch) => batch[index]!);
        const sortedDurations = samples.map((sample) => sample.durationMs).sort((a, b) => a - b);
        return {
          name,
          medianMs: sortedDurations[1]!,
          responseBytes: samples.at(-1)!.responseBytes,
          status: samples.at(-1)!.status,
        };
      });

      expect(detail.status).toBe(200);
      expect(detail.body.client ?? null).toBeNull();
      expect(secondaryStats).toEqual(expect.arrayContaining([
        expect.objectContaining({ name: "comments", status: 200 }),
        expect.objectContaining({ name: "activity", status: 200 }),
        expect.objectContaining({ name: "checklists", status: 200 }),
      ]));
      const commentsResponse = secondarySamples.at(-1)![0]!;
      expect(commentsResponse.body).toHaveLength(12);
      expect(commentsResponse.body.find((comment: any) =>
        comment.commentText.startsWith("Mobile benchmark comment 1:")
      )).toMatchObject({
        author: { id: adminId, name: "Visibility Test Admin" },
        reactions: [{
          emoji: "👍",
          count: 1,
          userReacted: true,
          users: ["Visibility Test Admin"],
        }],
      });

      await db.update(organizationsTable)
        .set({ clientsEnabled: true })
        .where(eq(organizationsTable.id, organizationId));
      const [benchmarkClient] = await db.insert(clientsTable).values({
        organizationId,
        name: `Ticket detail benchmark client ${runId}`,
      }).returning({ id: clientsTable.id });
      createdClientIds.push(benchmarkClient.id);
      await db.update(ticketsTable)
        .set({ clientId: benchmarkClient.id })
        .where(eq(ticketsTable.id, ticketId));
      const detailWithClient = await measure(detailPath);
      expect(detailWithClient.status).toBe(200);
      expect(detailWithClient.body.client).toMatchObject({
        id: benchmarkClient.id,
        name: `Ticket detail benchmark client ${runId}`,
      });

      console.info(
        `[ticket detail benchmark] clients=off mainSamples=${detailSamples.map((sample) => sample.durationMs.toFixed(1)).join(",")}ms ` +
        `mainMedian=${detailMedian.toFixed(1)}ms ` +
        `mobileRtt=100ms bandwidth=5Mbps ` +
        `${secondaryStats.map((sample) => `${sample.name}=${sample.medianMs.toFixed(1)}ms/${sample.responseBytes}B`).join(" ")} ` +
        `clients=on+linkedClient=${detailWithClient.durationMs.toFixed(1)}ms`,
      );
    } finally {
      await db.update(organizationsTable)
        .set({ clientsEnabled: true })
        .where(eq(organizationsTable.id, organizationId));
    }
  }, 30_000);
});
