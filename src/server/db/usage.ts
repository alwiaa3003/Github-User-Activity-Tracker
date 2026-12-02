import "server-only";
import { query } from "./pool";
import type { UsageMetric } from "./types";

// Days are UTC calendar days, computed inside Postgres so every server agrees.
const TODAY_UTC = "(now() AT TIME ZONE 'utc')::date";

/**
 * Adds 1 to today's counter, but only while it is below `limit`.
 * The check and the increment are a single SQL statement, so two requests
 * arriving at the same moment cannot both slip past the limit.
 *
 * Returns the new count, or null if the limit was already reached.
 */
export async function incrementIfBelow(
  userId: string,
  metric: UsageMetric,
  limit: number,
): Promise<number | null> {
  if (limit <= 0) return null;
  const rows = await query<{ count: number }>(
    `INSERT INTO usage_counters (user_id, metric, day, count)
     VALUES ($1, $2, ${TODAY_UTC}, 1)
     ON CONFLICT (user_id, metric, day) DO UPDATE
       SET count = usage_counters.count + 1
       WHERE usage_counters.count < $3
     RETURNING count`,
    [userId, metric, limit],
  );
  return rows[0]?.count ?? null;
}

/** Gives back one unit, e.g. when a counted request failed before doing any work. */
export async function decrement(userId: string, metric: UsageMetric): Promise<void> {
  await query(
    `UPDATE usage_counters SET count = count - 1
     WHERE user_id = $1 AND metric = $2 AND day = ${TODAY_UTC} AND count > 0`,
    [userId, metric],
  );
}

/** Today's count for one metric (0 if nothing was used yet). */
export async function getTodayCount(userId: string, metric: UsageMetric): Promise<number> {
  const rows = await query<{ count: number }>(
    `SELECT count FROM usage_counters WHERE user_id = $1 AND metric = $2 AND day = ${TODAY_UTC}`,
    [userId, metric],
  );
  return rows[0]?.count ?? 0;
}
