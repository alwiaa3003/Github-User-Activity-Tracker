import "server-only";
// RAG (retrieval-augmented generation): embed every activity event, store the
// vectors in pgvector, and find the events most similar to a question.
// Search is always scoped to the signed-in user's own tracked profiles.
import { AiError, embedTexts, EMBED_BATCH_SIZE, isAiConfigured } from "../ai";
import { db } from "../db";
import type { SearchRow } from "../db/activity";
import { eventEmbeddingText } from "./embed-text";
import { buildKeywordSearchQuery, buildSimilaritySearchQuery, toVectorLiteral } from "./search-query";

export type EmbedResult = { embedded: number; remaining: boolean; stoppedBy?: "rate_limited" | "error" };

/**
 * Embeds up to `max` events that don't have an embedding yet, in batches.
 * Stops quietly on rate limits: the rest stay NULL and are picked up next time.
 */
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

/**
 * Finds the user's events most relevant to `query`.
 * Semantic (vector) search when Gemini is available; if not, or if it is
 * rate-limited, falls back to keyword search so the feature still works.
 */
export async function searchActivity(
  userId: string,
  query: string,
  options: { profileIds?: string[]; since?: Date; limit?: number } = {},
): Promise<SearchOutcome> {
  const filters = { userId, ...options };

  if (isAiConfigured()) {
    try {
      // Catch up on a few un-embedded events first (e.g. if a background job was rate-limited).
      await embedPendingEvents(userId, { max: 100 });
      const [vector] = await embedTexts([{ text: query }], "query");
      const rows = await db.activity.runSearch(buildSimilaritySearchQuery(vector!, filters));
      // relaxed_order may return rows slightly out of order; sort by distance to be sure.
      rows.sort((a, b) => (a.distance ?? 1) - (b.distance ?? 1));
      if (rows.length > 0) {
        return { mode: "semantic", hits: rows.map((r) => ({ ...r, similarity: r.distance === null ? null : 1 - r.distance })) };
      }
    } catch (err) {
      if (!(err instanceof AiError)) throw err;
      // Fall through to keyword search.
    }
  }

  const keyword = buildKeywordSearchQuery(query, filters);
  const rows = keyword ? await db.activity.runSearch(keyword) : [];
  return { mode: "keyword", hits: rows.map((r) => ({ ...r, similarity: null })) };
}
