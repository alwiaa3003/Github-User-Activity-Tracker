import "server-only";
import { AiError } from "./ai";
import { HttpError } from "./http";

/** Maps AI failures to HTTP errors (status + friendly message) for API routes. */
export function aiErrorToHttp(err: unknown): unknown {
  if (!(err instanceof AiError)) return err;
  const status = { not_configured: 503, rate_limited: 429, unavailable: 503, bad_request: 502 }[err.kind];
  const headers: Record<string, string> = err.kind === "rate_limited" ? { "Retry-After": "60" } : {};
  return new HttpError(status, err.message, `ai_${err.kind}`, headers);
}
