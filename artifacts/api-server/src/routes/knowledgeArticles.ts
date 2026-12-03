import { Router, type IRouter } from "express";
import { requireAuth, requireAdmin } from "../middlewares/auth";
import { db, knowledgeArticlesTable, knowledgeProcedureProposalsTable, usersTable } from "@workspace/db";
import { eq, and, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { z } from "zod";

const router: IRouter = Router();
const proposalAuthorsTable = alias(usersTable, "knowledge_proposal_authors");
const proposalReviewersTable = alias(usersTable, "knowledge_proposal_reviewers");

const ArticleBody = z.object({
  title: z.string().min(1).max(300),
  content: z.string().min(1),
  category: z.string().max(100).optional().nullable(),
});

router.get("/knowledge-articles", requireAuth, requireAdmin, async (req, res): Promise<void> => {
  const currentUser = (req as any).currentUser;
  const orgId = currentUser.organizationId;

  const rows = await db
    .select({
      article: knowledgeArticlesTable,
      proposalId: knowledgeProcedureProposalsTable.id,
      proposerName: proposalAuthorsTable.name,
      reviewerName: proposalReviewersTable.name,
      reviewedAt: knowledgeProcedureProposalsTable.reviewedAt,
    })
    .from(knowledgeArticlesTable)
    .leftJoin(
      knowledgeProcedureProposalsTable,
      and(
        eq(knowledgeProcedureProposalsTable.knowledgeArticleId, knowledgeArticlesTable.id),
        eq(knowledgeProcedureProposalsTable.organizationId, knowledgeArticlesTable.organizationId),
        eq(knowledgeProcedureProposalsTable.status, "approved"),
      ),
    )
    .leftJoin(
      proposalAuthorsTable,
      and(
        eq(proposalAuthorsTable.id, knowledgeProcedureProposalsTable.createdBy),
        eq(proposalAuthorsTable.organizationId, knowledgeProcedureProposalsTable.organizationId),
      ),
    )
    .leftJoin(
      proposalReviewersTable,
      and(
        eq(proposalReviewersTable.id, knowledgeProcedureProposalsTable.reviewedBy),
        eq(proposalReviewersTable.organizationId, knowledgeProcedureProposalsTable.organizationId),
      ),
    )
    .where(orgId != null ? eq(knowledgeArticlesTable.organizationId, orgId) : sql`organization_id IS NULL`)
    .orderBy(sql`${knowledgeArticlesTable.updatedAt} DESC`);

  const articles = rows.map(({ article, proposalId, proposerName, reviewerName, reviewedAt }) => ({
    ...article,
    source: proposalId == null ? "admin" : "proposal",
    proposerName,
    reviewerName,
    reviewedAt,
  }));

  res.json(articles);
});

router.post("/knowledge-articles", requireAuth, requireAdmin, async (req, res): Promise<void> => {
  const currentUser = (req as any).currentUser;
  const parsed = ArticleBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Invalid request", message: parsed.error.message });
    return;
  }

  const [article] = await db
    .insert(knowledgeArticlesTable)
    .values({
      title: parsed.data.title,
      content: parsed.data.content,
      category: parsed.data.category ?? null,
      organizationId: currentUser.organizationId,
      createdBy: currentUser.id,
    })
    .returning();

  res.status(201).json(article);
});

router.put("/knowledge-articles/:id", requireAuth, requireAdmin, async (req, res): Promise<void> => {
  const currentUser = (req as any).currentUser;
  const orgId = currentUser.organizationId;
  const id = parseInt(Array.isArray(req.params.id) ? req.params.id[0] : req.params.id, 10);

  if (isNaN(id)) {
    res.status(400).json({ error: "Invalid ID" });
    return;
  }

  const parsed = ArticleBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Invalid request", message: parsed.error.message });
    return;
  }

  const [existing] = await db
    .select()
    .from(knowledgeArticlesTable)
    .where(
      and(
        eq(knowledgeArticlesTable.id, id),
        orgId != null ? eq(knowledgeArticlesTable.organizationId, orgId) : sql`organization_id IS NULL`
      )
    );

  if (!existing) {
    res.status(404).json({ error: "Article not found" });
    return;
  }

  const [updated] = await db
    .update(knowledgeArticlesTable)
    .set({
      title: parsed.data.title,
      content: parsed.data.content,
      category: parsed.data.category ?? null,
      updatedAt: new Date(),
    })
    .where(eq(knowledgeArticlesTable.id, id))
    .returning();

  res.json(updated);
});

router.delete("/knowledge-articles/:id", requireAuth, requireAdmin, async (req, res): Promise<void> => {
  const currentUser = (req as any).currentUser;
  const orgId = currentUser.organizationId;
  const id = parseInt(Array.isArray(req.params.id) ? req.params.id[0] : req.params.id, 10);

  if (isNaN(id)) {
    res.status(400).json({ error: "Invalid ID" });
    return;
  }

  const [existing] = await db
    .select()
    .from(knowledgeArticlesTable)
    .where(
      and(
        eq(knowledgeArticlesTable.id, id),
        orgId != null ? eq(knowledgeArticlesTable.organizationId, orgId) : sql`organization_id IS NULL`
      )
    );

  if (!existing) {
    res.status(404).json({ error: "Article not found" });
    return;
  }

  await db.delete(knowledgeArticlesTable).where(eq(knowledgeArticlesTable.id, id));
  res.status(204).send();
});

const ProcedureProposalBody = z.object({
  title: z.string().trim().min(1).max(300),
  content: z.string().trim().min(1).max(20000),
  category: z.string().trim().max(100).optional().nullable(),
});

router.post("/knowledge-procedure-proposals", requireAuth, async (req, res): Promise<void> => {
  const currentUser = (req as any).currentUser;
  const orgId = currentUser.organizationId;
  if (!Number.isInteger(orgId) || orgId <= 0) {
    res.status(403).json({ error: "Organization required" });
    return;
  }

  const parsed = ProcedureProposalBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Invalid request", message: parsed.error.message });
    return;
  }

  const [proposal] = await db.insert(knowledgeProcedureProposalsTable).values({
    organizationId: orgId,
    createdBy: currentUser.id,
    title: parsed.data.title,
    content: parsed.data.content,
    category: parsed.data.category?.trim() || null,
  }).returning();

  res.status(201).json({ id: proposal.id, status: proposal.status });
});

router.get("/knowledge-procedure-proposals", requireAuth, requireAdmin, async (req, res): Promise<void> => {
  const currentUser = (req as any).currentUser;
  const orgId = currentUser.organizationId;
  const proposals = await db
    .select({
      id: knowledgeProcedureProposalsTable.id,
      title: knowledgeProcedureProposalsTable.title,
      content: knowledgeProcedureProposalsTable.content,
      category: knowledgeProcedureProposalsTable.category,
      createdAt: knowledgeProcedureProposalsTable.createdAt,
      createdBy: knowledgeProcedureProposalsTable.createdBy,
      authorName: usersTable.name,
    })
    .from(knowledgeProcedureProposalsTable)
    .innerJoin(usersTable, eq(usersTable.id, knowledgeProcedureProposalsTable.createdBy))
    .where(and(
      eq(knowledgeProcedureProposalsTable.organizationId, orgId),
      eq(knowledgeProcedureProposalsTable.status, "pending"),
    ))
    .orderBy(knowledgeProcedureProposalsTable.createdAt);

  res.json(proposals);
});

const ReviewBody = z.object({ decision: z.enum(["approve", "reject"]) });

const EditProposalBody = z.object({
  title: z.string().trim().min(1).max(300),
  content: z.string().trim().min(1).max(20000),
  category: z.string().trim().max(100).nullable(),
  expected: z.object({
    title: z.string(),
    content: z.string(),
    category: z.string().nullable(),
  }),
});

router.patch("/knowledge-procedure-proposals/:id", requireAuth, requireAdmin, async (req, res): Promise<void> => {
  const currentUser = (req as any).currentUser;
  const orgId = currentUser.organizationId;
  const rawId = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
  const id = Number(rawId);
  const parsed = EditProposalBody.safeParse(req.body);
  if (!Number.isInteger(id) || id <= 0 || !parsed.success) {
    res.status(400).json({ error: "Invalid request" });
    return;
  }

  const result = await db.transaction(async (tx) => {
    const [proposal] = await tx
      .select()
      .from(knowledgeProcedureProposalsTable)
      .where(and(
        eq(knowledgeProcedureProposalsTable.id, id),
        eq(knowledgeProcedureProposalsTable.organizationId, orgId),
      ))
      .for("update");
    if (!proposal) return { kind: "not-found" as const };
    if (proposal.status !== "pending") return { kind: "conflict" as const };

    if (
      proposal.title !== parsed.data.expected.title
      || proposal.content !== parsed.data.expected.content
      || proposal.category !== parsed.data.expected.category
    ) {
      return { kind: "conflict" as const };
    }

    const [updated] = await tx
      .update(knowledgeProcedureProposalsTable)
      .set({
        title: parsed.data.title,
        content: parsed.data.content,
        category: parsed.data.category?.trim() || null,
      })
      .where(eq(knowledgeProcedureProposalsTable.id, id))
      .returning({
        id: knowledgeProcedureProposalsTable.id,
        title: knowledgeProcedureProposalsTable.title,
        content: knowledgeProcedureProposalsTable.content,
        category: knowledgeProcedureProposalsTable.category,
      });
    return { kind: "updated" as const, proposal: updated };
  });

  if (result.kind === "not-found") {
    res.status(404).json({ error: "Pending proposal not found" });
    return;
  }
  if (result.kind === "conflict") {
    res.status(409).json({ error: "Proposal changed since it was loaded" });
    return;
  }
  res.json(result.proposal);
});

router.patch("/knowledge-procedure-proposals/:id/review", requireAuth, requireAdmin, async (req, res): Promise<void> => {
  const currentUser = (req as any).currentUser;
  const orgId = currentUser.organizationId;
  const rawId = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
  const id = Number(rawId);
  const parsed = ReviewBody.safeParse(req.body);
  if (!Number.isInteger(id) || id <= 0 || !parsed.success) {
    res.status(400).json({ error: "Invalid request" });
    return;
  }

  const result = await db.transaction(async (tx) => {
    const [proposal] = await tx
      .select()
      .from(knowledgeProcedureProposalsTable)
      .where(and(
        eq(knowledgeProcedureProposalsTable.id, id),
        eq(knowledgeProcedureProposalsTable.organizationId, orgId),
        eq(knowledgeProcedureProposalsTable.status, "pending"),
      ))
      .for("update");
    if (!proposal) return null;

    const reviewedAt = new Date();
    if (parsed.data.decision === "reject") {
      await tx.update(knowledgeProcedureProposalsTable).set({
        status: "rejected",
        reviewedBy: currentUser.id,
        reviewedAt,
      }).where(eq(knowledgeProcedureProposalsTable.id, id));
      return { status: "rejected" as const };
    }

    const [article] = await tx.insert(knowledgeArticlesTable).values({
      organizationId: orgId,
      title: proposal.title,
      content: proposal.content,
      category: proposal.category,
      createdBy: proposal.createdBy,
    }).returning({ id: knowledgeArticlesTable.id });

    await tx.update(knowledgeProcedureProposalsTable).set({
      status: "approved",
      reviewedBy: currentUser.id,
      reviewedAt,
      knowledgeArticleId: article.id,
    }).where(eq(knowledgeProcedureProposalsTable.id, id));

    return { status: "approved" as const, articleId: article.id };
  });

  if (!result) {
    res.status(404).json({ error: "Pending proposal not found" });
    return;
  }
  res.json(result);
});

export default router;
