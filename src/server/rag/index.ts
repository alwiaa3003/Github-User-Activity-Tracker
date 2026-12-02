import "server-only";
import { AiError, embedTexts, EMBED_BATCH_SIZE, isAiConfigured } from "../ai";
import { db } from "../db";
import type { SearchRow } from "../db/activity";
import { eventEmbeddingText } from "./embed-text";
import { buildKeywordSearchQuery, buildSimilaritySearchQuery, toVectorLiteral } from "./search-query";

export type EmbedResult = { embedded: number; remaining: boolean; stoppedBy?: "rate_limited" | "error" };

export async function embedPendingEvents(
  userId: string,
  options: { profileId?: string; max?: number } = {},
): Promise<EmbedResult> {
  if (!isAiConfigured()) return { embedded: 0, remaining: true, stoppedBy: "error" };
  const max = options.max ?? 300;
  let embedded = 0;

  while (embedded < max) {
    const batch = await db.activity.listEventsMissingEmbedding(userId, Math.min(EMBED_BATCH_SIZE, max - embedded), options.profileId);
    if (batch.length === 0) return { embedded, remaining: false };
    try {
      const vectors = await embedTexts(batch.map((e) => ({ text: eventEmbeddingText(e), title: e.title })), "document");
      embedded += await db.activity.setEmbeddings(
        userId,
        batch.map((e, i) => ({ id: e.id, vector: toVectorLiteral(vectors[i]!) })),
      );
    } catch (err) {
      const stoppedBy = err instanceof AiError && err.kind === "rate_limited" ? "rate_limited" : "error";
      if (stoppedBy === "error") console.error("Embedding failed:", err instanceof Error ? err.message : err);
      return { embedded, remaining: true, stoppedBy };
    }
  }
  return { embedded, remaining: true };
}

export type SearchHit = SearchRow & { similarity: number | null };
export type SearchOutcome = { hits: SearchHit[]; mode: "semantic" | "keyword" };

export async function searchActivity(
  userId: string,
  query: string,
  options: { profileIds?: string[]; since?: Date; limit?: number } = {},
): Promise<SearchOutcome> {
  const filters = { userId, ...options };

  if (isAiConfigured()) {
    try {
      await embedPendingEvents(userId, { max: 100 });
      const [vector] = await embedTexts([{ text: query }], "query");
      const rows = await db.activity.runSearch(buildSimilaritySearchQuery(vector!, filters));
      rows.sort((a, b) => (a.distance ?? 1) - (b.distance ?? 1));
      if (rows.length > 0) {
        return { mode: "semantic", hits: rows.map((r) => ({ ...r, similarity: r.distance === null ? null : 1 - r.distance })) };
      }
    } catch (err) {
      if (!(err instanceof AiError)) throw err;
    }
  }

  const keyword = buildKeywordSearchQuery(query, filters);
  const rows = keyword ? await db.activity.runSearch(keyword) : [];
  return { mode: "keyword", hits: rows.map((r) => ({ ...r, similarity: null })) };
}
