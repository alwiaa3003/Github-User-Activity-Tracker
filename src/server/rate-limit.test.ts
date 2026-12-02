import { describe, expect, it } from "vitest";
import { RateLimiter } from "./rate-limit";

describe("RateLimiter", () => {
  it("allows up to the limit, then blocks until the window resets", () => {
    let now = 1_000_000;
    const limiter = new RateLimiter(3, 60_000, () => now);

    expect(limiter.check("u1").remaining).toBe(2);
    expect(limiter.check("u1").remaining).toBe(1);
    expect(limiter.check("u1")).toMatchObject({ allowed: true, remaining: 0 });

    const blocked = limiter.check("u1");
    expect(blocked.allowed).toBe(false);
    expect(blocked.retryAfterSeconds).toBe(60);

    now += 30_000;
    expect(limiter.check("u1").retryAfterSeconds).toBe(30);

    now += 30_000; // window over
    expect(limiter.check("u1")).toMatchObject({ allowed: true, remaining: 2 });
  });

  it("counts keys separately", () => {
    const limiter = new RateLimiter(1, 60_000, () => 0);
    expect(limiter.check("a").allowed).toBe(true);
    expect(limiter.check("a").allowed).toBe(false);
    expect(limiter.check("b").allowed).toBe(true);
  });
});
