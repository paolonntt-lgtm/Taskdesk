import { db } from "@workspace/db";
import { sql } from "drizzle-orm";

export type RetrievedKnowledgeArticle = {
  type: "article";
  id: number;
  title: string;
  content: string;
  rank: number;
  verified: true;
};

export type RetrievedKnowledgeProposal = {
  type: "article";
  id: number;
  title: string;
  content: string;
  category: string | null;
  rank: number;
  verified: false;
};

export async function searchKnowledgeArticles(
  keywords: readonly string[],
  organizationId: number,
): Promise<RetrievedKnowledgeArticle[]> {
  if (keywords.length === 0) return [];

  const ftsQuery = keywords.join(" ");
  const keywordRegex = keywords.join("|");

  // Weight titles more strongly; the regex fallback is title-only so a generic
  // body word cannot make an unrelated article look relevant.
  const articleRows = await db.execute(sql`
    SELECT
      id,
      title,
      content,
      ts_rank(
        setweight(to_tsvector('italian', title), 'A') ||
        setweight(to_tsvector('italian', content), 'B'),
        plainto_tsquery('italian', ${ftsQuery})
      ) AS rank
    FROM knowledge_articles
    WHERE
      organization_id = ${organizationId}
      AND (
        (
          setweight(to_tsvector('italian', title), 'A') ||
          setweight(to_tsvector('italian', content), 'B')
        ) @@ plainto_tsquery('italian', ${ftsQuery})
        OR title ~* ${keywordRegex}
      )
    ORDER BY rank DESC
    LIMIT 3
  `);

  return (articleRows.rows as Array<{ id: number; title: string; content: string; rank: number }>).map((row) => ({
    type: "article",
    id: Number(row.id),
    title: row.title,
    content: row.content,
    rank: Number(row.rank),
    verified: true,
  }));
}

export async function searchKnowledgeProcedureProposals(
  keywords: readonly string[],
  organizationId: number,
): Promise<RetrievedKnowledgeProposal[]> {
  if (keywords.length === 0) return [];

  const ftsQuery = keywords.join(" ");
  const keywordRegex = keywords.join("|");
  const rows = await db.execute(sql`
    SELECT id, title, content, category,
      ts_rank(
        setweight(to_tsvector('italian', title), 'A') ||
        setweight(to_tsvector('italian', content), 'B'),
        plainto_tsquery('italian', ${ftsQuery})
      ) AS rank
    FROM knowledge_procedure_proposals
    WHERE organization_id = ${organizationId}
      AND status = 'pending'
      AND (
        (
          setweight(to_tsvector('italian', title), 'A') ||
          setweight(to_tsvector('italian', content), 'B')
        ) @@ plainto_tsquery('italian', ${ftsQuery})
        OR title ~* ${keywordRegex}
      )
    ORDER BY rank DESC
    LIMIT 3
  `);

  return (rows.rows as Array<{
    id: number;
    title: string;
    content: string;
    category: string | null;
    rank: number;
  }>).map((row) => ({
    type: "article",
    id: Number(row.id),
    title: row.title,
    content: row.content,
    category: row.category,
    rank: Number(row.rank),
    verified: false,
  }));
}