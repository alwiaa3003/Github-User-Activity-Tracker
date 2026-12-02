// Converts database rows into the JSON shapes in src/lib/api-types.ts.
// Only fields listed here ever leave the server.
import type { ActivityEvent, ProfileSummary } from "@/lib/api-types";
import type { ActivityEventRow, GithubProfileRow } from "./db/types";

export function toProfileSummary(p: GithubProfileRow): ProfileSummary {
  return {
    id: p.id,
    login: p.login,
    name: p.name,
    avatarUrl: p.avatar_url,
    htmlUrl: p.html_url,
    bio: p.bio,
    publicRepos: p.public_repos,
    followers: p.followers,
    languages: p.languages ?? {},
    lastFetchedAt: p.last_fetched_at?.toISOString() ?? null,
  };
}

export function toActivityEvent(e: ActivityEventRow): ActivityEvent {
  return {
    id: e.id,
    type: e.type,
    repoName: e.repo_name,
    title: e.title,
    body: e.body,
    url: e.url,
    occurredAt: e.occurred_at.toISOString(),
  };
}
