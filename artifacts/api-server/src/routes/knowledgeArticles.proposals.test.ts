import { createServer, type Server } from "node:http";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  db,
  knowledgeArticlesTable,
  knowledgeProcedureProposalsTable,
  organizationsTable,
  pool,
  sessionsTable,
  usersTable,
} from "@workspace/db";
import { and, eq, inArray } from "drizzle-orm";
import app from "../app";
import { createSession } from "../lib/session";

const runId = crypto.randomUUID();
let server: Server;
let baseUrl: string;
let organizationId: number;
let otherOrganizationId: number;
let adminId: number;
let otherAdminId: number;
let userId: number;
let adminSessionId: string;
let otherAdminSessionId: string;
let userSessionId: string;
const createdProposalIds: number[] = [];
const createdArticleIds: number[] = [];

async function request(path: string, init: RequestInit = {}, sessionId = userSessionId) {
  const headers = new Headers(init.headers);
  headers.set("Cookie", `session_id=${sessionId}`);
  if (init.body !== undefined) headers.set("Content-Type", "application/json");
  const response = await fetch(`${baseUrl}${path}`, { ...init, headers });
  const text = await response.text();
  return { status: response.status, body: text ? JSON.parse(text) : null };
}

describe("knowledge procedure proposal review", () => {
  beforeAll(async () => {
    const organizations = await db.insert(organizationsTable).values([
      { name: `Knowledge proposal test ${runId}` },
      { name: `Other knowledge proposal test ${runId}` },
    ]).returning({ id: organizationsTable.id });
    organizationId = organizations[0].id;
    otherOrganizationId = organizations[1].id;

    const users = await db.insert(usersTable).values([
      {
        name: "Knowledge Proposal Admin",
        email: `knowledge-proposal-admin-${runId}@example.test`,
        passwordHash: "not-used-in-test",
        role: "admin",
        organizationId,
      },
      {
        name: "Other Knowledge Proposal Admin",
        email: `knowledge-proposal-other-admin-${runId}@example.test`,
        passwordHash: "not-used-in-test",
        role: "admin",
        organizationId: otherOrganizationId,
      },
      {
        name: "Knowledge Proposal User",
        email: `knowledge-proposal-user-${runId}@example.test`,
        passwordHash: "not-used-in-test",
        role: "user",
        organizationId,
      },
    ]).returning({ id: usersTable.id });
    [adminId, otherAdminId, userId] = users.map((user) => user.id);
    adminSessionId = await createSession(adminId);
    otherAdminSessionId = await createSession(otherAdminId);
    userSessionId = await createSession(userId);

    server = createServer(app);
    await new Promise<void>((resolve, reject) => {
      server.once("error", reject);
      server.listen(0, "127.0.0.1", resolve);
    });
    const address = server.address();
    if (!address || typeof address === "string") throw new Error("Test server did not expose an address");
    baseUrl = `http://127.0.0.1:${address.port}`;
  });

  afterAll(async () => {
    if (server) {
      await new Promise<void>((resolve, reject) => {
        server.close((error) => error ? reject(error) : resolve());
      });
    }
    if (createdArticleIds.length > 0) {
      await db.delete(knowledgeArticlesTable).where(
        inArray(knowledgeArticlesTable.id, createdArticleIds),
      );
    }
    if (createdProposalIds.length > 0) {
      await db.delete(knowledgeProcedureProposalsTable).where(
        inArray(knowledgeProcedureProposalsTable.id, createdProposalIds),
      );
    }
    for (const sessionId of [adminSessionId, otherAdminSessionId, userSessionId].filter(Boolean)) {
      await db.delete(sessionsTable).where(eq(sessionsTable.sessionId, sessionId));
    }
    for (const id of [adminId, otherAdminId, userId].filter(Boolean)) {
      await db.delete(usersTable).where(eq(usersTable.id, id));
    }
    for (const id of [organizationId, otherOrganizationId].filter(Boolean)) {
      await db.delete(organizationsTable).where(eq(organizationsTable.id, id));
    }
    await pool.end();
  });

  it("submits proposals as an authenticated user and restricts review to same-organization admins", async () => {
    const directArticle = await request("/api/knowledge-articles", {
      method: "POST",
      body: JSON.stringify({
        title: `Direct admin procedure ${runId}`,
        content: "Added directly by an administrator.",
      }),
    }, adminSessionId);
    expect(directArticle.status).toBe(201);
    createdArticleIds.push(directArticle.body.id);

    const otherOrgArticle = await request("/api/knowledge-articles", {
      method: "POST",
      body: JSON.stringify({
        title: `Other organization procedure ${runId}`,
        content: "This article belongs to another organization.",
      }),
    }, otherAdminSessionId);
    expect(otherOrgArticle.status).toBe(201);
    createdArticleIds.push(otherOrgArticle.body.id);

    const submission = await request("/api/knowledge-procedure-proposals", {
      method: "POST",
      body: JSON.stringify({
        title: `Close the service safely ${runId}`,
        content: "Check that the service is stopped before maintenance.",
        category: "Operations",
      }),
    });
    expect(submission.status).toBe(201);
    createdProposalIds.push(submission.body.id);
    expect(submission.body.status).toBe("pending");

    expect((await request("/api/knowledge-procedure-proposals", {}, userSessionId)).status).toBe(403);
    const otherOrgQueue = await request("/api/knowledge-procedure-proposals", {}, otherAdminSessionId);
    expect(otherOrgQueue.status).toBe(200);
    expect(otherOrgQueue.body).toEqual([]);

    const queue = await request("/api/knowledge-procedure-proposals", {}, adminSessionId);
    expect(queue.status).toBe(200);
    expect(queue.body).toHaveLength(1);
    expect(queue.body[0]).toMatchObject({
      id: submission.body.id,
      authorName: "Knowledge Proposal User",
      category: "Operations",
    });

    const unauthorizedEdit = await request(`/api/knowledge-procedure-proposals/${submission.body.id}`, {
      method: "PATCH",
      body: JSON.stringify({
        title: "Unauthorized edit",
        content: "This should not be saved.",
        category: null,
        expected: {
          title: queue.body[0].title,
          content: queue.body[0].content,
          category: queue.body[0].category,
        },
      }),
    }, userSessionId);
    expect(unauthorizedEdit.status).toBe(403);

    const crossOrgEdit = await request(`/api/knowledge-procedure-proposals/${submission.body.id}`, {
      method: "PATCH",
      body: JSON.stringify({
        title: "Cross-organization edit",
        content: "This should not be saved.",
        category: null,
        expected: {
          title: queue.body[0].title,
          content: queue.body[0].content,
          category: queue.body[0].category,
        },
      }),
    }, otherAdminSessionId);
    expect(crossOrgEdit.status).toBe(404);

    const staleEdit = await request(`/api/knowledge-procedure-proposals/${submission.body.id}`, {
      method: "PATCH",
      body: JSON.stringify({
        title: "Stale version",
        content: "This must not overwrite a newer edit.",
        category: null,
        expected: {
          title: "A title loaded before the latest version",
          content: queue.body[0].content,
          category: queue.body[0].category,
        },
      }),
    }, adminSessionId);
    expect(staleEdit.status).toBe(409);

    const editedProposal = await request(`/api/knowledge-procedure-proposals/${submission.body.id}`, {
      method: "PATCH",
      body: JSON.stringify({
        title: `Corrected service shutdown ${runId}`,
        content: "Verify the service is fully stopped before beginning maintenance.",
        category: "Maintenance",
        expected: {
          title: queue.body[0].title,
          content: queue.body[0].content,
          category: queue.body[0].category,
        },
      }),
    }, adminSessionId);
    expect(editedProposal.status).toBe(200);
    expect(editedProposal.body).toMatchObject({
      title: `Corrected service shutdown ${runId}`,
      content: "Verify the service is fully stopped before beginning maintenance.",
      category: "Maintenance",
    });
    const pendingAfterEdit = await db.select().from(knowledgeProcedureProposalsTable).where(
      eq(knowledgeProcedureProposalsTable.id, submission.body.id),
    );
    expect(pendingAfterEdit[0]).toMatchObject({
      status: "pending",
      createdBy: userId,
      title: `Corrected service shutdown ${runId}`,
      content: "Verify the service is fully stopped before beginning maintenance.",
      category: "Maintenance",
    });

    const crossOrgReview = await request(`/api/knowledge-procedure-proposals/${submission.body.id}/review`, {
      method: "PATCH",
      body: JSON.stringify({ decision: "approve" }),
    }, otherAdminSessionId);
    expect(crossOrgReview.status).toBe(404);

    const approval = await request(`/api/knowledge-procedure-proposals/${submission.body.id}/review`, {
      method: "PATCH",
      body: JSON.stringify({ decision: "approve" }),
    }, adminSessionId);
    expect(approval.status).toBe(200);
    expect(approval.body.status).toBe("approved");
    createdArticleIds.push(approval.body.articleId);

    const editAfterApproval = await request(`/api/knowledge-procedure-proposals/${submission.body.id}`, {
      method: "PATCH",
      body: JSON.stringify({
        title: "Changed after approval",
        content: "This edit must not change the published article.",
        category: "Operations",
        expected: {
          title: `Corrected service shutdown ${runId}`,
          content: "Verify the service is fully stopped before beginning maintenance.",
          category: "Maintenance",
        },
      }),
    }, adminSessionId);
    expect(editAfterApproval.status).toBe(409);

    const publishedArticle = await db.select().from(knowledgeArticlesTable).where(and(
      eq(knowledgeArticlesTable.id, approval.body.articleId),
      eq(knowledgeArticlesTable.organizationId, organizationId),
    ));
    expect(publishedArticle[0]).toMatchObject({
      title: `Corrected service shutdown ${runId}`,
      content: "Verify the service is fully stopped before beginning maintenance.",
      category: "Maintenance",
      createdBy: userId,
    });

    const [organizationArticle] = await db.insert(knowledgeArticlesTable).values({
      organizationId,
      title: `Procedure with a foreign author reference ${runId}`,
      content: "This fixture verifies proposer names stay organization-scoped.",
      createdBy: adminId,
    }).returning({ id: knowledgeArticlesTable.id });
    createdArticleIds.push(organizationArticle.id);
    const [foreignAuthorProposal] = await db.insert(knowledgeProcedureProposalsTable).values({
      organizationId,
      title: `Procedure with a foreign author reference ${runId}`,
      content: "This fixture verifies proposer names stay organization-scoped.",
      status: "approved",
      createdBy: otherAdminId,
      reviewedBy: adminId,
      reviewedAt: new Date(),
      knowledgeArticleId: organizationArticle.id,
    }).returning({ id: knowledgeProcedureProposalsTable.id });
    createdProposalIds.push(foreignAuthorProposal.id);

    const articles = await request("/api/knowledge-articles", {}, adminSessionId);
    expect(articles.status).toBe(200);
    expect(articles.body).toEqual(expect.arrayContaining([
      expect.objectContaining({
        id: directArticle.body.id,
        source: "admin",
        proposerName: null,
        reviewerName: null,
        reviewedAt: null,
      }),
      expect.objectContaining({
        id: approval.body.articleId,
        source: "proposal",
        proposerName: "Knowledge Proposal User",
        reviewerName: "Knowledge Proposal Admin",
        reviewedAt: expect.any(String),
      }),
      expect.objectContaining({
        id: organizationArticle.id,
        source: "proposal",
        proposerName: null,
        reviewerName: "Knowledge Proposal Admin",
      }),
    ]));
    expect(articles.body).not.toEqual(expect.arrayContaining([
      expect.objectContaining({ id: otherOrgArticle.body.id }),
    ]));
    const otherOrgArticles = await request("/api/knowledge-articles", {}, otherAdminSessionId);
    expect(otherOrgArticles.status).toBe(200);
    expect(otherOrgArticles.body).toEqual([
      expect.objectContaining({
        id: otherOrgArticle.body.id,
        source: "admin",
      }),
    ]);

    const editedApprovedArticle = await request(`/api/knowledge-articles/${approval.body.articleId}`, {
      method: "PUT",
      body: JSON.stringify({
        title: `Updated approved procedure ${runId}`,
        content: "Updated content after approval.",
        category: "Operations",
      }),
    }, adminSessionId);
    expect(editedApprovedArticle.status).toBe(200);
    const articlesAfterEdit = await request("/api/knowledge-articles", {}, adminSessionId);
    expect(articlesAfterEdit.body).toEqual(expect.arrayContaining([
      expect.objectContaining({
        id: approval.body.articleId,
        source: "proposal",
        proposerName: "Knowledge Proposal User",
        reviewerName: "Knowledge Proposal Admin",
        reviewedAt: expect.any(String),
      }),
    ]));
    expect((await request("/api/knowledge-procedure-proposals", {}, adminSessionId)).body).toEqual([]);

    const rejectedSubmission = await request("/api/knowledge-procedure-proposals", {
      method: "POST",
      body: JSON.stringify({
        title: `Do not publish this procedure ${runId}`,
        content: "This proposal should remain unpublished.",
      }),
    });
    expect(rejectedSubmission.status).toBe(201);
    createdProposalIds.push(rejectedSubmission.body.id);
    const rejection = await request(`/api/knowledge-procedure-proposals/${rejectedSubmission.body.id}/review`, {
      method: "PATCH",
      body: JSON.stringify({ decision: "reject" }),
    }, adminSessionId);
    expect(rejection.status).toBe(200);
    expect(rejection.body.status).toBe("rejected");
    expect(await db.select().from(knowledgeArticlesTable).where(eq(
      knowledgeArticlesTable.title,
      `Do not publish this procedure ${runId}`,
    ))).toEqual([]);
  }, 30000);
});
