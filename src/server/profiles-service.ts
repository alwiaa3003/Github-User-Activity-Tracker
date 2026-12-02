import "server-only";
// Business logic for tracked profiles, shared by the API routes, the chat
// agent's tools and the MCP server.
import type { DashboardData } from "@/lib/api-types";
import { db } from "./db";
import type { GithubProfileRow, UserRow } from "./db/types";
import { toActivityEvent, toProfileSummary } from "./dto";
import { createGitHubClient, GitHubError, type GitHubClient } from "./github/client";
import type { NewActivityEvent } from "./db/activity";
import { applyPushCommits, needsCommitEnrichment, normalizeEvents, pushRange } from "./github/normalize";
import { HttpError } from "./http";
import { assertCanAddProfile } from "./usage";

export type RefreshResult = {
  profile: GithubProfileRow;
  created: boolean;
  fetched: number;
  inserted: number;
};

/** Maps GitHub failures to HTTP errors with friendly messages. */
export function githubErrorToHttp(err: unknown): unknown {
  if (!(err instanceof GitHubError)) return err;
  switch (err.kind) {
    case "not_found":
      return new HttpError(404, err.message, "github_not_found");
    case "rate_limited": {
      const seconds = err.retryAt ? Math.max(1, Math.ceil((err.retryAt.getTime() - Date.now()) / 1000)) : 60;
      return new HttpError(429, err.message, "github_rate_limited", { "Retry-After": String(seconds) });
    }
    case "network":
    case "upstream":
      return new HttpError(502, err.message, `github_${err.kind}`);
  }
}

/**
 * Fetches a GitHub user's profile, recent events and languages, and stores them
 * for `user`. Safe to call repeatedly: known events are skipped.
 */
export async function refreshProfile(
  user: UserRow,
  username: string,
  options: { githubToken?: string | null; client?: GitHubClient } = {},
): Promise<RefreshResult> {
  const gh = options.client ?? createGitHubClient({ token: options.githubToken });
  const existing = await db.profiles.getProfileByLogin(user.id, username);
  // Plan limit: refreshing a tracked profile is always allowed; a new one must fit.
  if (!existing) await assertCanAddProfile(user);

  try {
    const ghUser = await gh.getUser(username);
    const [rawEvents, languages] = await Promise.all([
      gh.getRecentEvents(ghUser.login),
      gh.getLanguages(ghUser.login),
    ]);

    const profile = await db.profiles.upsertProfile(user.id, {
      githubId: ghUser.id,
      login: ghUser.login,
      name: ghUser.name ?? null,
      avatarUrl: ghUser.avatar_url ?? null,
      htmlUrl: ghUser.html_url ?? null,
      bio: ghUser.bio ?? null,
      publicRepos: ghUser.public_repos ?? null,
      followers: ghUser.followers ?? null,
      languages,
    });

    // Only new events need work; known ones are skipped by insertEvents anyway.
    const normalized = normalizeEvents(rawEvents);
    const known = await db.activity.existingGithubEventIds(user.id, profile.id, normalized.map((e) => e.githubEventId));
    const fresh = normalized.filter((e) => !known.has(e.githubEventId));

    const enriched = await enrichPushCommits(gh, fresh, options.githubToken ? 15 : 3);
    const inserted = await db.activity.insertEvents(user.id, profile.id, enriched);
    return { profile, created: !existing, fetched: rawEvents.length, inserted };
  } catch (err) {
    throw githubErrorToHttp(err);
  }
}

/**
 * GitHub's events API no longer includes commit messages in push events, so
 * for up to `max` of the newest pushes we ask the compare API for them.
 * Best effort: any failure just leaves that push without commit messages.
 */
async function enrichPushCommits(gh: GitHubClient, events: NewActivityEvent[], max: number): Promise<NewActivityEvent[]> {
  const targets = new Set(events.filter(needsCommitEnrichment).slice(0, max).map((e) => e.githubEventId));
  return Promise.all(
    events.map(async (event) => {
      const range = targets.has(event.githubEventId) ? pushRange(event) : null;
      if (!range) return event;
      try {
        const commits = await gh.getCompareCommits(event.repoName, range.before, range.head);
        return applyPushCommits(event, commits);
      } catch {
        return event;
      }
    }),
  );
}

/** Everything the dashboard shows for one tracked profile, or null if not tracked. */
export async function getDashboard(userId: string, login: string): Promise<DashboardData | null> {
  const profile = await db.profiles.getProfileByLogin(userId, login);
  if (!profile) return null;

  const [events, topRepos, weekly, byType] = await Promise.all([
    db.activity.listEventsForProfile(userId, profile.id, 100),
    db.activity.topRepos(userId, profile.id, 5),
    db.activity.weeklyCounts(userId, profile.id, 12),
    db.activity.countsByType(userId, profile.id),
  ]);

  return {
    profile: toProfileSummary(profile),
    events: events.map(toActivityEvent),
    stats: {
      total: Object.values(byType).reduce((a, b) => a + b, 0),
      byType,
      topRepos: topRepos.map((r) => ({ repo: r.repo_name, count: r.count })),
      weekly,
    },
  };
}
