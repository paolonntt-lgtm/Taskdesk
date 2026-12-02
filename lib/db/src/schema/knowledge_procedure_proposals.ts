import { pgTable, serial, text, integer, timestamp, index } from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";
import { organizationsTable } from "./organizations";
import { usersTable } from "./users";
import { knowledgeArticlesTable } from "./knowledge_articles";

export const knowledgeProcedureProposalsTable = pgTable("knowledge_procedure_proposals", {
  id: serial("id").primaryKey(),
  organizationId: integer("organization_id").notNull().references(() => organizationsTable.id, { onDelete: "cascade" }),
  title: text("title").notNull(),
  content: text("content").notNull(),
  category: text("category"),
  status: text("status").notNull().default("pending"),
  createdBy: integer("created_by").notNull().references(() => usersTable.id, { onDelete: "cascade" }),
  reviewedBy: integer("reviewed_by").references(() => usersTable.id, { onDelete: "set null" }),
  reviewedAt: timestamp("reviewed_at", { withTimezone: true }),
  knowledgeArticleId: integer("knowledge_article_id").references(() => knowledgeArticlesTable.id, { onDelete: "set null" }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  index("knowledge_procedure_proposals_org_status_idx").on(table.organizationId, table.status),
  index("knowledge_procedure_proposals_fts_idx").using("gin", sql`to_tsvector('italian', ${table.title} || ' ' || ${table.content})`),
]);

export type KnowledgeProcedureProposal = typeof knowledgeProcedureProposalsTable.$inferSelect;
