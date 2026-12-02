import { describe, expect, it, vi } from "vitest";
import { backoffDelay, RetryGaveUpError, withRetry } from "./retry";

const noJitter = () => 0;

describe("backoffDelay", () => {
  it("doubles each attempt and is capped", () => {
    expect([0, 1, 2, 3, 4, 5].map((a) => backoffDelay(a, 1000, 10_000, noJitter))).toEqual([1000, 2000, 4000, 8000, 10_000, 10_000]);
  });

  it("adds at most 25% jitter", () => {
    expect(backoffDelay(1, 1000, 10_000, () => 1)).toBe(2500);
  });
});

describe("withRetry", () => {
  it("returns the first success without waiting", async () => {
    const sleep = vi.fn(async () => {});
    await expect(withRetry(async () => "ok", { sleep })).resolves.toBe("ok");
    expect(sleep).not.toHaveBeenCalled();
  });

  it("retries retryable errors with growing delays, then succeeds", async () => {
    const sleep = vi.fn<(ms: number) => Promise<void>>(async () => {});
    let calls = 0;
    const result = await withRetry(
      async () => {
        calls++;
        if (calls < 3) throw new Error("429");
        return "done";
      },
      { sleep, random: noJitter, baseDelayMs: 100 },
    );
    expect(result).toBe("done");
    expect(sleep.mock.calls.map((c) => c[0])).toEqual([100, 200]);
  });

  it("throws non-retryable errors immediately", async () => {
    const fn = vi.fn(async () => {
      throw new Error("400 bad request");
    });
    await expect(withRetry(fn, { isRetryable: () => false, sleep: async () => {} })).rejects.toThrow("400 bad request");
    expect(fn).toHaveBeenCalledTimes(1);
  });

  it("gives up after the configured number of retries", async () => {
    const fn = vi.fn(async () => {
      throw new Error("still 429");
    });
    const err = await withRetry(fn, { retries: 2, sleep: async () => {} }).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(RetryGaveUpError);
    expect((err as RetryGaveUpError).attempts).toBe(3);
    expect(fn).toHaveBeenCalledTimes(3);
  });

  it("uses a server-suggested delay when it is short enough", async () => {
    const sleep = vi.fn<(ms: number) => Promise<void>>(async () => {});
    let calls = 0;
    await withRetry(
      async () => {
        if (calls++ === 0) throw new Error("429");
        return 1;
      },
      { sleep, suggestedDelayMs: () => 3000 },
    );
    expect(sleep).toHaveBeenCalledWith(3000);
  });

  it("stops early when the suggested delay is too long", async () => {
    const fn = vi.fn(async () => {
      throw new Error("429");
    });
    await expect(withRetry(fn, { suggestedDelayMs: () => 60_000, maxDelayMs: 15_000, sleep: async () => {} })).rejects.toBeInstanceOf(RetryGaveUpError);
    expect(fn).toHaveBeenCalledTimes(1);
  });
});
