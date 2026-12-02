// Builds the SQL for activity search. Pure functions: they return SQL text with
// $1, $2... placeholders and a separate list of values. No user input is ever
// put into the SQL text itself; only the *number* of placeholders changes.

import { EMBEDDING_DIMENSIONS } from "../embedding-config";

export type SearchFilters = {
  /** Always required: results are scoped to this app user. */
  userId: string;
  /** Limit to these tracked profiles (ids). Empty or missing = all of the user's profiles. */
  profileIds?: string[];
  /** Only events at or after this time. */
  since?: Date;
  limit?: number;
};

export type BuiltQuery = { text: string; values: unknown[] };

const MAX_LIMIT = 25;

const RESULT_COLUMNS = `e.id, e.type, e.repo_name, e.title, e.body, e.url, e.occurred_at, p.login`;

/**
 * Converts an embedding to pgvector's text form "[0.1,0.2,...]".
 * Throws on wrong length or non-finite numbers, so bad data never reaches SQL.
 */
export function toVectorLiteral(values: number[]): string {
  if (values.length !== EMBEDDING_DIMENSIONS) {
    throw new Error(`Embedding must have ${EMBEDDING_DIMENSIONS} dimensions, got ${values.length}.`);
  }
  if (!values.every(Number.isFinite)) throw new Error("Embedding contains non-finite numbers.");
  return `[${values.join(",")}]`;
}

function clampLimit(limit: number | undefined): number {
  return Math.min(MAX_LIMIT, Math.max(1, Math.floor(limit ?? 8)));
}

/** Shared WHERE conditions; `values` already holds the earlier parameters. */
function scopeConditions(f: SearchFilters, values: unknown[]): string[] {
  values.push(f.userId);
  const conditions = [`e.user_id = $${values.length}`];
  if (f.profileIds && f.profileIds.length > 0) {
    values.push(f.profileIds);
    conditions.push(`e.profile_id = ANY($${values.length}::uuid[])`);
  }
  if (f.since) {
    values.push(f.since.toISOString());
    conditions.push(`e.occurred_at >= $${values.length}::timestamptz`);
  }
  return conditions;
}

/** Nearest events by cosine distance (`<=>`), closest first. */
export function buildSimilaritySearchQuery(embedding: number[], f: SearchFilters): BuiltQuery {
  const values: unknown[] = [toVectorLiteral(embedding)];
  const conditions = scopeConditions(f, values);
  conditions.push("e.embedding IS NOT NULL");
  values.push(clampLimit(f.limit));

  const text = `SELECT ${RESULT_COLUMNS}, (e.embedding <=> $1::vector) AS distance
FROM activity_events e
JOIN github_profiles p ON p.id = e.profile_id AND p.user_id = e.user_id
WHERE ${conditions.join(" AND ")}
ORDER BY e.embedding <=> $1::vector
LIMIT $${values.length}`;
  return { text, values };
}

/** Escapes LIKE wildcards so user text is matched literally. */
export function escapeLike(text: string): string {
  return text.replace(/[\\%_]/g, (c) => `\\${c}`);
}

/** Words worth searching for: letters/digits, at least 3 chars, at most 6 words. */
export function keywordsFrom(query: string): string[] {
  const words = query.toLowerCase().match(/[\p{L}\p{N}][\p{L}\p{N}._-]{2,}/gu) ?? [];
  const stop = new Set(["the", "and", "what", "did", "does", "with", "for", "this", "that", "work", "worked", "on", "last", "week", "from", "about", "has", "have"]);
  return [...new Set(words.filter((w) => !stop.has(w)))].slice(0, 6);
}

/**
 * Fallback when embeddings are unavailable: events whose title, body or repo
 * contains any keyword, ranked by how many keywords match, then newest first.
 * Returns null if the query has no usable keywords.
 */
export function buildKeywordSearchQuery(query: string, f: SearchFilters): BuiltQuery | null {
  const words = keywordsFrom(query);
  if (words.length === 0) return null;

  const values: unknown[] = [];
  const conditions = scopeConditions(f, values);
  values.push(words.map((w) => `%${escapeLike(w)}%`));
  const patterns = `$${values.length}::text[]`;
  values.push(clampLimit(f.limit));

  // Score = number of patterns matched anywhere in the event's text.
  const text = `SELECT ${RESULT_COLUMNS}, NULL::float AS distance
FROM activity_events e
JOIN github_profiles p ON p.id = e.profile_id AND p.user_id = e.user_id
WHERE ${conditions.join(" AND ")}
  AND (e.title || ' ' || coalesce(e.body, '') || ' ' || e.repo_name) ILIKE ANY (${patterns})
ORDER BY (SELECT count(*) FROM unnest(${patterns}) AS w(pattern)
          WHERE (e.title || ' ' || coalesce(e.body, '') || ' ' || e.repo_name) ILIKE w.pattern) DESC,
         e.occurred_at DESC
LIMIT $${values.length}`;
  return { text, values };
}
