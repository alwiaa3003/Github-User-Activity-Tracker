import "server-only";
import { query } from "./pool";
import type { UsageMetric } from "./types";

const TODAY_UTC = "(now() AT TIME ZONE 'utc')::date";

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

export async function decrement(userId: string, metric: UsageMetric): Promise<void> {
  await query(
    `UPDATE usage_counters SET count = count - 1
     WHERE user_id = $1 AND metric = $2 AND day = ${TODAY_UTC} AND count > 0`,
    [userId, metric],
  );
}

export async function getTodayCount(userId: string, metric: UsageMetric): Promise<number> {
  const rows = await query<{ count: number }>(
    `SELECT count FROM usage_counters WHERE user_id = $1 AND metric = $2 AND day = ${TODAY_UTC}`,
    [userId, metric],
  );
  return rows[0]?.count ?? 0;
}
