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

/** Human message for any thrown value. */
export function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : "Something went wrong.";
}
