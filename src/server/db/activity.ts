import "server-only";
import { query } from "./pool";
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

export async function getEventsByIds(userId: string, ids: string[]): Promise<ActivityEventRow[]> {
  if (ids.length === 0) return [];
  return query<ActivityEventRow>(
    `SELECT ${EVENT_COLUMNS} FROM activity_events WHERE user_id = $1 AND id = ANY($2::uuid[])`,
    [userId, ids],
  );
}
