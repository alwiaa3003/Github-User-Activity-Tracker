import "server-only";
import { query, withTransaction } from "./pool";
import type { ActivityEventRow, ActivityType } from "./types";

// All columns except `embedding` (vectors are large and only used inside SQL).
const EVENT_COLUMNS = `id, user_id, profile_id, github_event_id, type, repo_name, title, body,
  url, occurred_at, details, created_at`;

export type NewActivityEvent = {
  githubEventId: string;
  type: ActivityType;
  repoName: string;
  title: string;
  body: string | null;
  url: string | null;
  occurredAt: Date;
  details: Record<string, unknown>;
};

/**
 * Bulk-inserts events for one profile. Events already stored (same GitHub
 * event id) are skipped, so re-fetching a profile is idempotent.
 *
 * Uses one query with unnest() over array parameters instead of building a
 * VALUES list, so the SQL text is fixed and every value stays parameterized.
 * The profile must belong to userId (checked in the WHERE EXISTS).
 *
 * Returns the number of newly inserted events.
 */
export async function insertEvents(
  userId: string,
  profileId: string,
  events: NewActivityEvent[],
): Promise<number> {
  if (events.length === 0) return 0;

  const rows = await query<{ id: string }>(
    `INSERT INTO activity_events
       (user_id, profile_id, github_event_id, type, repo_name, title, body, url, occurred_at, details)
     SELECT $1::uuid, $2::uuid, e.github_event_id, e.type, e.repo_name, e.title, e.body, e.url, e.occurred_at, e.details
     FROM unnest($3::text[], $4::text[], $5::text[], $6::text[], $7::text[], $8::text[],
                 $9::timestamptz[], $10::jsonb[])
       AS e(github_event_id, type, repo_name, title, body, url, occurred_at, details)
     WHERE EXISTS (SELECT 1 FROM github_profiles p WHERE p.id = $2 AND p.user_id = $1)
     ON CONFLICT (profile_id, github_event_id) DO NOTHING
     RETURNING id`,
    [
      userId,
      profileId,
      events.map((e) => e.githubEventId),
      events.map((e) => e.type),
      events.map((e) => e.repoName),
      events.map((e) => e.title),
      events.map((e) => e.body),
      events.map((e) => e.url),
      events.map((e) => e.occurredAt.toISOString()),
      events.map((e) => JSON.stringify(e.details)),
    ],
  );
  return rows.length;
}

/** Which of these GitHub event ids are already stored for the profile. */
export async function existingGithubEventIds(
  userId: string,
  profileId: string,
  githubEventIds: string[],
): Promise<Set<string>> {
  if (githubEventIds.length === 0) return new Set();
  const rows = await query<{ github_event_id: string }>(
    `SELECT github_event_id FROM activity_events
     WHERE user_id = $1 AND profile_id = $2 AND github_event_id = ANY($3::text[])`,
    [userId, profileId, githubEventIds],
  );
  return new Set(rows.map((r) => r.github_event_id));
}

/** Newest-first events for one profile. */
export async function listEventsForProfile(
  userId: string,
  profileId: string,
  limit = 100,
): Promise<ActivityEventRow[]> {
  return query<ActivityEventRow>(
    `SELECT ${EVENT_COLUMNS} FROM activity_events
     WHERE user_id = $1 AND profile_id = $2
     ORDER BY occurred_at DESC
     LIMIT $3`,
    [userId, profileId, limit],
  );
}

/** Repositories with the most events for one profile. */
export async function topRepos(
  userId: string,
  profileId: string,
  limit = 5,
): Promise<{ repo_name: string; count: number }[]> {
  return query<{ repo_name: string; count: number }>(
    `SELECT repo_name, count(*)::int AS count
     FROM activity_events
     WHERE user_id = $1 AND profile_id = $2
     GROUP BY repo_name
     ORDER BY count DESC, max(occurred_at) DESC
     LIMIT $3`,
    [userId, profileId, limit],
  );
}

/**
 * Event counts per week (weeks start on Monday, UTC) for the last `weeks`
 * weeks, including weeks with zero events, oldest first.
 */
export async function weeklyCounts(
  userId: string,
  profileId: string,
  weeks = 12,
): Promise<{ week: string; count: number }[]> {
  return query<{ week: string; count: number }>(
    `SELECT to_char(w.week, 'YYYY-MM-DD') AS week, count(e.id)::int AS count
     FROM generate_series(
            date_trunc('week', now() AT TIME ZONE 'utc') - ($3::int - 1) * interval '1 week',
            date_trunc('week', now() AT TIME ZONE 'utc'),
            interval '1 week'
          ) AS w(week)
     LEFT JOIN activity_events e
       ON e.user_id = $1 AND e.profile_id = $2
      AND date_trunc('week', e.occurred_at AT TIME ZONE 'utc') = w.week
     GROUP BY w.week
     ORDER BY w.week`,
    [userId, profileId, weeks],
  );
}

/** Number of events per type for one profile. */
export async function countsByType(
  userId: string,
  profileId: string,
): Promise<Record<string, number>> {
  const rows = await query<{ type: string; count: number }>(
    `SELECT type, count(*)::int AS count FROM activity_events
     WHERE user_id = $1 AND profile_id = $2 GROUP BY type`,
    [userId, profileId],
  );
  return Object.fromEntries(rows.map((r) => [r.type, r.count]));
}

/** Events that still need an embedding (newest first), optionally for one profile. */
export async function listEventsMissingEmbedding(
  userId: string,
  limit: number,
  profileId?: string,
): Promise<ActivityEventRow[]> {
  return query<ActivityEventRow>(
    `SELECT ${EVENT_COLUMNS} FROM activity_events
     WHERE user_id = $1 AND embedding IS NULL AND ($2::uuid IS NULL OR profile_id = $2::uuid)
     ORDER BY occurred_at DESC
     LIMIT $3`,
    [userId, profileId ?? null, limit],
  );
}

/** Stores embeddings (pgvector text form "[...]") for the user's events in one statement. */
export async function setEmbeddings(
  userId: string,
  items: { id: string; vector: string }[],
): Promise<number> {
  if (items.length === 0) return 0;
  const rows = await query<{ id: string }>(
    `UPDATE activity_events e
     SET embedding = v.embedding::vector
     FROM unnest($2::uuid[], $3::text[]) AS v(id, embedding)
     WHERE e.id = v.id AND e.user_id = $1
     RETURNING e.id`,
    [userId, items.map((i) => i.id), items.map((i) => i.vector)],
  );
  return rows.length;
}

export type SearchRow = {
  id: string;
  type: ActivityType;
  repo_name: string;
  title: string;
  body: string | null;
  url: string | null;
  occurred_at: Date;
  login: string;
  distance: number | null;
};

/**
 * Runs a query from src/server/rag/search-query.ts. Inside one transaction we
 * turn on pgvector's iterative index scan, so filtering by user after the HNSW
 * lookup still returns enough rows. set_config is used instead of SET because
 * it never fails, even where the setting is unknown.
 */
export async function runSearch(built: { text: string; values: unknown[] }): Promise<SearchRow[]> {
  return withTransaction(async (client) => {
    await client.query("SELECT set_config('hnsw.iterative_scan', 'relaxed_order', true)");
    const result = await client.query<SearchRow>(built.text, built.values);
    return result.rows;
  });
}

export type PeriodStats = {
  total: number;
  activeDays: number;
  byType: Record<string, number>;
  topRepos: { repo: string; count: number }[];
};

/** Activity numbers for one profile since a given time (used by compare_users). */
export async function periodStats(userId: string, profileId: string, since: Date): Promise<PeriodStats> {
  const [totals, types, repos] = await Promise.all([
    query<{ total: number; active_days: number }>(
      `SELECT count(*)::int AS total,
              count(DISTINCT (occurred_at AT TIME ZONE 'utc')::date)::int AS active_days
       FROM activity_events WHERE user_id = $1 AND profile_id = $2 AND occurred_at >= $3`,
      [userId, profileId, since.toISOString()],
    ),
    query<{ type: string; count: number }>(
      `SELECT type, count(*)::int AS count FROM activity_events
       WHERE user_id = $1 AND profile_id = $2 AND occurred_at >= $3 GROUP BY type ORDER BY count DESC`,
      [userId, profileId, since.toISOString()],
    ),
    query<{ repo_name: string; count: number }>(
      `SELECT repo_name, count(*)::int AS count FROM activity_events
       WHERE user_id = $1 AND profile_id = $2 AND occurred_at >= $3
       GROUP BY repo_name ORDER BY count DESC LIMIT 3`,
      [userId, profileId, since.toISOString()],
    ),
  ]);
  return {
    total: totals[0]?.total ?? 0,
    activeDays: totals[0]?.active_days ?? 0,
    byType: Object.fromEntries(types.map((t) => [t.type, t.count])),
    topRepos: repos.map((r) => ({ repo: r.repo_name, count: r.count })),
  };
}

export async function getEventsByIds(userId: string, ids: string[]): Promise<ActivityEventRow[]> {
  if (ids.length === 0) return [];
  return query<ActivityEventRow>(
    `SELECT ${EVENT_COLUMNS} FROM activity_events WHERE user_id = $1 AND id = ANY($2::uuid[])`,
    [userId, ids],
  );
}
