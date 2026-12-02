export type RateLimitResult = {
  allowed: boolean;
  remaining: number;
  retryAfterSeconds: number;
};

type Window = { count: number; resetAt: number };

export class RateLimiter {
  private windows = new Map<string, Window>();

  constructor(
    private readonly limit: number,
    private readonly windowMs: number,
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

  private cleanup(now: number) {
    if (this.windows.size < 10_000) return;
    for (const [key, w] of this.windows) {
      if (now >= w.resetAt) this.windows.delete(key);
    }
  }
}

export const rateLimiters = {
  read: new RateLimiter(120, 60_000),
  github: new RateLimiter(10, 60_000),
  ai: new RateLimiter(10, 60_000),
};

export type RateLimitBucket = keyof typeof rateLimiters;
