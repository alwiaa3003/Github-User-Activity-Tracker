export type RetryOptions = {
  retries?: number;
  baseDelayMs?: number;
  maxDelayMs?: number;
  isRetryable?: (err: unknown) => boolean;
  suggestedDelayMs?: (err: unknown) => number | null;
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
