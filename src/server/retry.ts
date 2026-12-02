// Retry with exponential backoff, for calls to rate-limited services (Gemini's
// free tier returns HTTP 429 when you go over its per-minute limits).
//
// Delay before retry n (0-based) = min(maxDelayMs, baseDelayMs * 2^n) plus up
// to 25% random "jitter", so many clients don't all retry at the same moment.
// If the service says how long to wait (Gemini's `retryDelay`), we use that.

export type RetryOptions = {
  /** How many times to retry after the first failure. */
  retries?: number;
  baseDelayMs?: number;
  maxDelayMs?: number;
  /** Decides whether an error is worth retrying. */
  isRetryable?: (err: unknown) => boolean;
  /** Reads a server-suggested wait time in ms from an error, if any. */
  suggestedDelayMs?: (err: unknown) => number | null;
  /** Injected in tests so they don't actually wait. */
  sleep?: (ms: number) => Promise<void>;
  random?: () => number;
  onRetry?: (info: { attempt: number; delayMs: number; error: unknown }) => void;
};

const defaultSleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

export function backoffDelay(attempt: number, baseDelayMs: number, maxDelayMs: number, random = Math.random): number {
  const exponential = Math.min(maxDelayMs, baseDelayMs * 2 ** attempt);
  return Math.round(exponential + exponential * 0.25 * random());
}

export class RetryGaveUpError extends Error {
  constructor(readonly lastError: unknown, readonly attempts: number) {
    super(`Gave up after ${attempts} attempts`);
    this.name = "RetryGaveUpError";
  }
}

/**
 * Runs `fn`, retrying retryable failures. Non-retryable errors are thrown
 * immediately. If a server-suggested delay is longer than `maxDelayMs`, we stop
 * retrying (waiting that long would make the user stare at a spinner).
 */
export async function withRetry<T>(fn: () => Promise<T>, options: RetryOptions = {}): Promise<T> {
  const {
    retries = 3,
    baseDelayMs = 1000,
    maxDelayMs = 15_000,
    isRetryable = () => true,
    suggestedDelayMs = () => null,
    sleep = defaultSleep,
    random = Math.random,
    onRetry,
  } = options;

  for (let attempt = 0; ; attempt++) {
    try {
      return await fn();
    } catch (err) {
      if (!isRetryable(err)) throw err;
      if (attempt >= retries) throw new RetryGaveUpError(err, attempt + 1);

      const suggested = suggestedDelayMs(err);
      if (suggested !== null && suggested > maxDelayMs) throw new RetryGaveUpError(err, attempt + 1);

      const delayMs = suggested ?? backoffDelay(attempt, baseDelayMs, maxDelayMs, random);
      onRetry?.({ attempt: attempt + 1, delayMs, error: err });
      await sleep(delayMs);
    }
  }
}
