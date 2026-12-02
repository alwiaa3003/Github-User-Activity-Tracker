// A small in-memory, fixed-window rate limiter.
//
// Each key (e.g. "user-id:chat") gets `limit` requests per `windowMs`. When the
// window ends, the count starts again from zero.
//
// Limitation (documented in DECISIONS.md): counts live in this server process's
// memory, so on serverless hosts with several instances each instance counts
// separately. Plan limits (Phase 10) are stored in Postgres and are exact.

export type RateLimitResult = {
  allowed: boolean;
  remaining: number;
  /** Seconds until the current window resets. */
  retryAfterSeconds: number;
};

type Window = { count: number; resetAt: number };

export class RateLimiter {
  private windows = new Map<string, Window>();

  constructor(
    private readonly limit: number,
    private readonly windowMs: number,
    // Injected so tests can control time.
    private readonly now: () => number = Date.now,
  ) {}

  check(key: string): RateLimitResult {
    const now = this.now();
    let w = this.windows.get(key);

    if (!w || now >= w.resetAt) {
      w = { count: 0, resetAt: now + this.windowMs };
      this.windows.set(key, w);
      this.cleanup(now);
    }

    const retryAfterSeconds = Math.max(1, Math.ceil((w.resetAt - now) / 1000));
    if (w.count >= this.limit) {
      return { allowed: false, remaining: 0, retryAfterSeconds };
    }
    w.count++;
    return { allowed: true, remaining: this.limit - w.count, retryAfterSeconds };
  }

  /** Drops expired windows so memory does not grow forever. */
  private cleanup(now: number) {
    if (this.windows.size < 10_000) return;
    for (const [key, w] of this.windows) {
      if (now >= w.resetAt) this.windows.delete(key);
    }
  }
}

// Shared limiters, one per kind of work. Numbers are per user.
export const rateLimiters = {
  /** Cheap reads (lists, dashboard data). */
  read: new RateLimiter(120, 60_000),
  /** Calls that hit the GitHub API. */
  github: new RateLimiter(10, 60_000),
  /** Calls that hit Gemini (summary, chat). */
  ai: new RateLimiter(10, 60_000),
};

export type RateLimitBucket = keyof typeof rateLimiters;
