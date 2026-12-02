import { EMBEDDING_DIMENSIONS } from "../embedding-config";

export type SearchFilters = {
  userId: string;
  profileIds?: string[];
  since?: Date;
  limit?: number;
};

export type BuiltQuery = { text: string; values: unknown[] };

const MAX_LIMIT = 25;

const RESULT_COLUMNS = `e.id, e.type, e.repo_name, e.title, e.body, e.url, e.occurred_at, p.login`;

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

export function escapeLike(text: string): string {
  return text.replace(/[\\%_]/g, (c) => `\\${c}`);
}

export function keywordsFrom(query: string): string[] {
  const words = query.toLowerCase().match(/[\p{L}\p{N}][\p{L}\p{N}._-]{2,}/gu) ?? [];
  const stop = new Set(["the", "and", "what", "did", "does", "with", "for", "this", "that", "work", "worked", "on", "last", "week", "from", "about", "has", "have"]);
  return [...new Set(words.filter((w) => !stop.has(w)))].slice(0, 6);
}

export function buildKeywordSearchQuery(query: string, f: SearchFilters): BuiltQuery | null {
  const words = keywordsFrom(query);
  if (words.length === 0) return null;

  const values: unknown[] = [];
  const conditions = scopeConditions(f, values);
  values.push(words.map((w) => `%${escapeLike(w)}%`));
  const patterns = `$${values.length}::text[]`;
  values.push(clampLimit(f.limit));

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
