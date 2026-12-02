// Server-side GitHub REST API client.
//
// - Uses the signed-in user's OAuth token when available (5,000 requests/hour
//   instead of 60 for anonymous calls). If that token is rejected (revoked),
//   it retries once without a token.
// - Turns every failure into a GitHubError with a clear `kind`, so the API
//   can show a helpful message.
import { z } from "zod";
import type { RawGitHubEvent } from "./normalize";

const API = "https://api.github.com";
const TIMEOUT_MS = 10_000;
/** GitHub's events API returns at most 300 events (3 pages of 100). */
const MAX_EVENT_PAGES = 3;

export type GitHubErrorKind = "not_found" | "rate_limited" | "network" | "upstream";

export class GitHubError extends Error {
  constructor(
    readonly kind: GitHubErrorKind,
    message: string,
    /** For rate limits: when it is safe to try again. */
    readonly retryAt: Date | null = null,
  ) {
    super(message);
    this.name = "GitHubError";
  }
}

export type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

export type GitHubClientOptions = {
  token?: string | null;
  /** Injected in tests; defaults to the global fetch. */
  fetchImpl?: FetchLike;
};

const userSchema = z.object({
  id: z.number(),
  login: z.string(),
  name: z.string().nullable().optional(),
  avatar_url: z.string().nullable().optional(),
  html_url: z.string().nullable().optional(),
  bio: z.string().nullable().optional(),
  public_repos: z.number().nullable().optional(),
  followers: z.number().nullable().optional(),
  type: z.string().optional(),
});
export type GitHubUser = z.infer<typeof userSchema>;

const eventSchema = z.object({
  id: z.union([z.string(), z.number()]).transform(String),
  type: z.string(),
  created_at: z.string(),
  repo: z.object({ name: z.string() }),
  payload: z.unknown().optional(),
});

const compareSchema = z.object({
  commits: z.array(z.object({ sha: z.string(), commit: z.object({ message: z.string() }) })),
});

const repoSchema = z.object({
  language: z.string().nullable().optional(),
  fork: z.boolean().optional(),
});

/** Reads GitHub's rate-limit headers, if this response is a rate-limit error. */
function rateLimitInfo(res: Response): Date | null {
  if (res.status !== 403 && res.status !== 429) return null;
  const remaining = res.headers.get("x-ratelimit-remaining");
  const reset = res.headers.get("x-ratelimit-reset"); // unix seconds
  const retryAfter = res.headers.get("retry-after"); // seconds (secondary limits)

  if (retryAfter && Number.isFinite(Number(retryAfter))) {
    return new Date(Date.now() + Number(retryAfter) * 1000);
  }
  if (remaining === "0" && reset && Number.isFinite(Number(reset))) {
    return new Date(Number(reset) * 1000);
  }
  if (res.status === 429) return new Date(Date.now() + 60_000);
  return null;
}

export function createGitHubClient(options: GitHubClientOptions = {}) {
  const fetchImpl: FetchLike = options.fetchImpl ?? ((input, init) => fetch(input, init));
  let token = options.token ?? null;

  async function request(path: string): Promise<Response> {
    const headers: Record<string, string> = {
      Accept: "application/vnd.github+json",
      "X-GitHub-Api-Version": "2022-11-28",
      "User-Agent": "github-user-activity-tracker",
    };
    if (token) headers.Authorization = `Bearer ${token}`;

    let res: Response;
    try {
      res = await fetchImpl(`${API}${path}`, {
        headers,
        signal: AbortSignal.timeout(TIMEOUT_MS),
        cache: "no-store",
      });
    } catch (err) {
      const timedOut = err instanceof Error && (err.name === "TimeoutError" || err.name === "AbortError");
      throw new GitHubError(
        "network",
        timedOut ? "GitHub took too long to respond. Please try again." : "Could not reach GitHub. Check your connection and try again.",
      );
    }

    // A rejected token (e.g. revoked by the user): drop it and retry anonymously once.
    if (res.status === 401 && token) {
      token = null;
      return request(path);
    }
    return res;
  }

  async function getJson(path: string, notFoundMessage: string): Promise<unknown> {
    const res = await request(path);
    if (res.ok) return res.json();

    if (res.status === 404) throw new GitHubError("not_found", notFoundMessage);
    const retryAt = rateLimitInfo(res);
    if (retryAt) {
      const minutes = Math.max(1, Math.ceil((retryAt.getTime() - Date.now()) / 60_000));
      throw new GitHubError(
        "rate_limited",
        `GitHub's rate limit was reached. Please try again in about ${minutes} minute${minutes === 1 ? "" : "s"}.`,
        retryAt,
      );
    }
    throw new GitHubError("upstream", `GitHub returned an unexpected error (${res.status}). Please try again later.`);
  }

  return {
    /** GET /users/{login}. Throws GitHubError("not_found") for unknown users. */
    async getUser(login: string): Promise<GitHubUser> {
      const json = await getJson(`/users/${encodeURIComponent(login)}`, `GitHub user "${login}" was not found.`);
      const parsed = userSchema.safeParse(json);
      if (!parsed.success) throw new GitHubError("upstream", "GitHub returned an unexpected user format.");
      return parsed.data;
    },

    /** GET /users/{login}/events, up to 300 most recent events (about 90 days max). */
    async getRecentEvents(login: string): Promise<RawGitHubEvent[]> {
      const events: RawGitHubEvent[] = [];
      for (let page = 1; page <= MAX_EVENT_PAGES; page++) {
        const json = await getJson(
          `/users/${encodeURIComponent(login)}/events?per_page=100&page=${page}`,
          `GitHub user "${login}" was not found.`,
        );
        const list = Array.isArray(json) ? json : [];
        for (const item of list) {
          const parsed = eventSchema.safeParse(item);
          if (parsed.success) events.push(parsed.data);
        }
        if (list.length < 100) break; // last page
      }
      return events;
    },

    /** Commits between two SHAs of a repo ("owner/name"), oldest first. */
    async getCompareCommits(repo: string, before: string, head: string): Promise<{ sha: string; message: string }[]> {
      const [owner, name] = repo.split("/");
      const path = `/repos/${encodeURIComponent(owner ?? "")}/${encodeURIComponent(name ?? "")}/compare/${encodeURIComponent(before)}...${encodeURIComponent(head)}`;
      const parsed = compareSchema.safeParse(await getJson(path, `Commits for ${repo} were not found.`));
      if (!parsed.success) return [];
      return parsed.data.commits.map((c) => ({ sha: c.sha, message: c.commit.message }));
    },

    /** Language -> number of the user's own (non-fork) repos, from their 100 most recently pushed repos. */
    async getLanguages(login: string): Promise<Record<string, number>> {
      const json = await getJson(
        `/users/${encodeURIComponent(login)}/repos?type=owner&sort=pushed&per_page=100`,
        `GitHub user "${login}" was not found.`,
      );
      const counts: Record<string, number> = {};
      for (const item of Array.isArray(json) ? json : []) {
        const repo = repoSchema.safeParse(item);
        const language = repo.success ? repo.data.language : null;
        if (language && !repo.data?.fork) counts[language] = (counts[language] ?? 0) + 1;
      }
      return counts;
    },
  };
}

export type GitHubClient = ReturnType<typeof createGitHubClient>;
