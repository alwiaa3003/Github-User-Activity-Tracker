import { describe, expect, it, vi } from "vitest";
import { createGitHubClient, GitHubError, type FetchLike } from "./client";

const json = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", ...headers } });

const user = { id: 1, login: "octocat", name: "The Octocat", avatar_url: null, html_url: "https://github.com/octocat", bio: null, public_repos: 8, followers: 10 };
const event = (id: number) => ({ id: String(id), type: "WatchEvent", created_at: "2026-11-01T00:00:00Z", repo: { name: "a/b" }, payload: {} });

function mockFetch(handler: (url: string, init?: RequestInit) => Response | Promise<Response>) {
  return vi.fn<FetchLike>(async (url, init) => handler(url, init));
}

describe("GitHub client", () => {
  it("sends the token and the API headers", async () => {
    const fetchImpl = mockFetch(() => json(user));
    await createGitHubClient({ token: "gho_123", fetchImpl }).getUser("octocat");
    const [url, init] = fetchImpl.mock.calls[0]!;
    expect(url).toBe("https://api.github.com/users/octocat");
    const headers = init!.headers as Record<string, string>;
    expect(headers.Authorization).toBe("Bearer gho_123");
    expect(headers["X-GitHub-Api-Version"]).toBe("2022-11-28");
  });

  it("works without a token", async () => {
    const fetchImpl = mockFetch(() => json(user));
    await createGitHubClient({ fetchImpl }).getUser("octocat");
    expect((fetchImpl.mock.calls[0]![1]!.headers as Record<string, string>).Authorization).toBeUndefined();
  });

  it("reports unknown users as not_found", async () => {
    const client = createGitHubClient({ fetchImpl: mockFetch(() => json({ message: "Not Found" }, 404)) });
    await expect(client.getUser("nobody-here")).rejects.toMatchObject({ kind: "not_found", message: expect.stringContaining("nobody-here") });
  });

  it("detects the primary rate limit and when it resets", async () => {
    const reset = Math.floor(Date.now() / 1000) + 600;
    const client = createGitHubClient({
      fetchImpl: mockFetch(() => json({ message: "API rate limit exceeded" }, 403, { "x-ratelimit-remaining": "0", "x-ratelimit-reset": String(reset) })),
    });
    const err = await client.getUser("octocat").catch((e: unknown) => e);
    expect(err).toBeInstanceOf(GitHubError);
    expect((err as GitHubError).kind).toBe("rate_limited");
    expect((err as GitHubError).retryAt!.getTime()).toBe(reset * 1000);
    expect((err as GitHubError).message).toMatch(/10 minutes/);
  });

  it("detects secondary rate limits via Retry-After", async () => {
    const client = createGitHubClient({ fetchImpl: mockFetch(() => json({}, 429, { "retry-after": "30" })) });
    await expect(client.getUser("octocat")).rejects.toMatchObject({ kind: "rate_limited" });
  });

  it("treats a plain 403 (not a rate limit) as an upstream error", async () => {
    const client = createGitHubClient({ fetchImpl: mockFetch(() => json({}, 403, { "x-ratelimit-remaining": "42" })) });
    await expect(client.getUser("octocat")).rejects.toMatchObject({ kind: "upstream" });
  });

  it("maps network failures and timeouts to network errors", async () => {
    const offline = createGitHubClient({ fetchImpl: mockFetch(() => Promise.reject(new TypeError("fetch failed"))) });
    await expect(offline.getUser("octocat")).rejects.toMatchObject({ kind: "network", message: expect.stringMatching(/Could not reach GitHub/) });

    const timeout = Object.assign(new Error("timed out"), { name: "TimeoutError" });
    const slow = createGitHubClient({ fetchImpl: mockFetch(() => Promise.reject(timeout)) });
    await expect(slow.getUser("octocat")).rejects.toMatchObject({ kind: "network", message: expect.stringMatching(/too long/) });
  });

  it("retries anonymously once if the token is rejected", async () => {
    const fetchImpl = mockFetch((_url, init) => {
      const auth = (init!.headers as Record<string, string>).Authorization;
      return auth ? json({ message: "Bad credentials" }, 401) : json(user);
    });
    await expect(createGitHubClient({ token: "revoked", fetchImpl }).getUser("octocat")).resolves.toMatchObject({ login: "octocat" });
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });

  it("reads up to 3 pages of events and stops at a short page", async () => {
    const pages: Record<string, unknown[]> = {
      "1": Array.from({ length: 100 }, (_, i) => event(i)),
      "2": Array.from({ length: 30 }, (_, i) => event(100 + i)),
    };
    const fetchImpl = mockFetch((url) => json(pages[new URL(url).searchParams.get("page")!] ?? []));
    const events = await createGitHubClient({ fetchImpl }).getRecentEvents("octocat");
    expect(events).toHaveLength(130);
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });

  it("never requests more than 3 pages", async () => {
    const fetchImpl = mockFetch(() => json(Array.from({ length: 100 }, (_, i) => event(i))));
    await createGitHubClient({ fetchImpl }).getRecentEvents("octocat");
    expect(fetchImpl).toHaveBeenCalledTimes(3);
  });

  it("skips malformed events instead of failing", async () => {
    const fetchImpl = mockFetch(() => json([event(1), { nope: true }, event(2)]));
    expect(await createGitHubClient({ fetchImpl }).getRecentEvents("octocat")).toHaveLength(2);
  });

  it("counts languages of the user's own, non-fork repos", async () => {
    const fetchImpl = mockFetch(() =>
      json([
        { language: "TypeScript", fork: false },
        { language: "TypeScript", fork: false },
        { language: "Go", fork: false },
        { language: "Rust", fork: true },
        { language: null, fork: false },
      ]),
    );
    expect(await createGitHubClient({ fetchImpl }).getLanguages("octocat")).toEqual({ TypeScript: 2, Go: 1 });
  });

  it("URL-encodes the username", async () => {
    const fetchImpl = mockFetch(() => json(user));
    await createGitHubClient({ fetchImpl }).getUser("a/../b");
    expect(fetchImpl.mock.calls[0]![0]).toBe("https://api.github.com/users/a%2F..%2Fb");
  });
});
