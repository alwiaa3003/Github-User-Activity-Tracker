// Helpers shared by every Route Handler: consistent JSON errors, body parsing
// with zod, and a wrapper that turns thrown errors into responses.
import { z } from "zod";
import { firstIssue } from "@/lib/validation";
import { rateLimiters, type RateLimitBucket } from "./rate-limit";

/** An error that is safe to show to the user, with an HTTP status. */
export class HttpError extends Error {
  constructor(
    readonly status: number,
    message: string,
    readonly code: string = "error",
    readonly headers: Record<string, string> = {},
  ) {
    super(message);
    this.name = "HttpError";
  }
}

/** JSON error body used by every route: { error: { code, message } }. */
export function errorResponse(err: unknown): Response {
  if (err instanceof HttpError) {
    return Response.json(
      { error: { code: err.code, message: err.message } },
      { status: err.status, headers: err.headers },
    );
  }
  if (err instanceof z.ZodError) {
    return Response.json(
      { error: { code: "invalid_input", message: firstIssue(err) } },
      { status: 400 },
    );
  }
  // Unknown errors: log the details on the server, show a generic message.
  console.error("Unhandled API error:", err);
  return Response.json(
    { error: { code: "internal", message: "Something went wrong. Please try again." } },
    { status: 500 },
  );
}

/**
 * Wraps a Route Handler so any thrown error becomes a JSON error response.
 *   export const GET = route(async (req) => { ... });
 */
export function route<Ctx>(
  handler: (req: Request, ctx: Ctx) => Promise<Response>,
): (req: Request, ctx: Ctx) => Promise<Response> {
  return async (req, ctx) => {
    try {
      return await handler(req, ctx);
    } catch (err) {
      return errorResponse(err);
    }
  };
}

const MAX_BODY_BYTES = 16 * 1024;

/** Reads a JSON body (max 16 KB) and validates it with a zod schema. */
export async function parseBody<T extends z.ZodType>(req: Request, schema: T): Promise<z.infer<T>> {
  const text = await req.text();
  if (text.length > MAX_BODY_BYTES) {
    throw new HttpError(413, "Request body is too large.", "body_too_large");
  }
  let json: unknown;
  try {
    json = text ? JSON.parse(text) : {};
  } catch {
    throw new HttpError(400, "Request body must be valid JSON.", "invalid_json");
  }
  const result = schema.safeParse(json);
  if (!result.success) {
    throw new HttpError(400, firstIssue(result.error), "invalid_input");
  }
  return result.data;
}

/** Validates route params (or any plain object) with a zod schema. */
export function parseParams<T extends z.ZodType>(value: unknown, schema: T): z.infer<T> {
  const result = schema.safeParse(value);
  if (!result.success) {
    throw new HttpError(400, firstIssue(result.error), "invalid_input");
  }
  return result.data;
}

/** Throws a 429 HttpError if `key` has used up its allowance in `bucket`. */
export function enforceRateLimit(bucket: RateLimitBucket, key: string): void {
  const result = rateLimiters[bucket].check(`${bucket}:${key}`);
  if (!result.allowed) {
    throw new HttpError(
      429,
      `Too many requests. Please wait ${result.retryAfterSeconds} seconds and try again.`,
      "rate_limited",
      { "Retry-After": String(result.retryAfterSeconds) },
    );
  }
}
