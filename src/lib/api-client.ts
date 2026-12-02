// Browser-side helper for calling our own API routes.
// Turns error responses ({ error: { code, message } }) into ApiClientError.
import type { ApiErrorBody } from "./api-types";

export class ApiClientError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code: string,
  ) {
    super(message);
    this.name = "ApiClientError";
  }
}

export async function apiFetch<T>(url: string, init: RequestInit = {}): Promise<T> {
  let res: Response;
  try {
    res = await fetch(url, {
      ...init,
      headers: { "Content-Type": "application/json", ...init.headers },
    });
  } catch {
    throw new ApiClientError("Network error. Check your connection and try again.", 0, "network");
  }

  if (res.status === 204) return undefined as T;
  const body = (await res.json().catch(() => null)) as T | ApiErrorBody | null;

  if (!res.ok) {
    const err = (body as ApiErrorBody | null)?.error;
    if (res.status === 401) {
      // Session expired: a full page load to sign in (clears client state), then back here.
      const back = encodeURIComponent(window.location.pathname + window.location.search);
      // eslint-disable-next-line @next/next/no-location-assign-relative-destination -- a full reload is intended here
      window.location.assign(`${window.location.origin}/signin?callbackUrl=${back}`);
    }
    throw new ApiClientError(err?.message ?? `Request failed (${res.status}).`, res.status, err?.code ?? "error");
  }
  return body as T;
}

/**
 * POSTs to a streaming endpoint and calls `onChunk` with each piece of text
 * as it arrives. Error responses (JSON) become ApiClientError.
 */
export async function streamFromApi(url: string, body: unknown, onChunk: (text: string) => void, signal?: AbortSignal): Promise<void> {
  let res: Response;
  try {
    res = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body ?? {}), signal });
  } catch (err) {
    if (err instanceof DOMException && err.name === "AbortError") return;
    throw new ApiClientError("Network error. Check your connection and try again.", 0, "network");
  }
  if (!res.ok || !res.body) {
    const json = (await res.json().catch(() => null)) as ApiErrorBody | null;
    throw new ApiClientError(json?.error.message ?? `Request failed (${res.status}).`, res.status, json?.error.code ?? "error");
  }
  const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    onChunk(value);
  }
}

/** Like streamFromApi, but for NDJSON: calls `onEvent` with each parsed line. */
export async function streamNdjson<T>(url: string, body: unknown, onEvent: (event: T) => void, signal?: AbortSignal): Promise<void> {
  let buffer = "";
  await streamFromApi(
    url,
    body,
    (chunk) => {
      buffer += chunk;
      const lines = buffer.split("\n");
      buffer = lines.pop() ?? ""; // keep a partial last line for the next chunk
      for (const line of lines) if (line.trim()) onEvent(JSON.parse(line) as T);
    },
    signal,
  );
  if (buffer.trim()) onEvent(JSON.parse(buffer) as T);
}

/** Human message for any thrown value. */
export function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : "Something went wrong.";
}
