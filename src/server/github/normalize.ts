// Turns raw GitHub "events API" objects into one clean, flat shape that the
// rest of the app (database, dashboard, AI) can rely on.
//
// GitHub's payloads differ per event type and have changed over time (for
// example, push events may or may not include a `commits` list), so every
// field is read defensively and falls back to something sensible.
//
// NOTE: titles and bodies contain text written by GitHub users (commit
// messages, PR descriptions). It is stored as plain data and is always treated
// as untrusted by the AI layer.

import type { ActivityType } from "@/server/db/types";
import type { NewActivityEvent } from "@/server/db/activity";

/** The minimal shape every GitHub event has. Everything else lives in `payload`. */
export type RawGitHubEvent = {
  id: string;
  type: string;
  created_at: string;
  repo: { name: string };
  payload?: unknown;
};

export const MAX_TITLE_CHARS = 300;
export const MAX_BODY_CHARS = 2000;
const MAX_COMMITS_KEPT = 20;

// ---------- small, safe readers for unknown JSON ----------

type Obj = Record<string, unknown>;

function obj(value: unknown): Obj {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as Obj) : {};
}
function str(value: unknown): string | null {
  return typeof value === "string" && value.length > 0 ? value : null;
}
function num(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

/**
 * Cleans user-written text: removes NUL characters (Postgres rejects them),
 * trims, and cuts to a maximum length.
 */
export function cleanText(value: string | null, max: number): string | null {
  if (value === null) return null;
  const cleaned = value.replace(/\u0000/g, "").trim();
  if (!cleaned) return null;
  return cleaned.length > max ? `${cleaned.slice(0, max - 1)}…` : cleaned;
}

function firstLine(text: string | null): string | null {
  return text ? (text.split("\n")[0] ?? null) : null;
}

function capitalize(word: string): string {
  return word.charAt(0).toUpperCase() + word.slice(1);
}

function plural(n: number, word: string): string {
  return `${n} ${word}${n === 1 ? "" : "s"}`;
}

// ---------- the normalizer ----------

type Normalized = Omit<NewActivityEvent, "githubEventId" | "repoName" | "occurredAt">;

/** Returns null for events that cannot be used (missing id, repo or date). */
export function normalizeEvent(raw: RawGitHubEvent): NewActivityEvent | null {
  const occurredAt = new Date(raw.created_at);
  if (!raw.id || !raw.repo?.name || Number.isNaN(occurredAt.getTime())) return null;

  const repo = raw.repo.name;
  const repoUrl = `https://github.com/${repo}`;
  const p = obj(raw.payload);
  const n = normalizeByType(raw.type, repo, repoUrl, p);

  return {
    githubEventId: String(raw.id),
    repoName: repo,
    occurredAt,
    type: n.type,
    title: cleanText(n.title, MAX_TITLE_CHARS) ?? raw.type,
    body: cleanText(n.body, MAX_BODY_CHARS),
    url: n.url,
    details: n.details,
  };
}

function normalizeByType(type: string, repo: string, repoUrl: string, p: Obj): Normalized {
  switch (type) {
    case "PushEvent":
      return normalizePush(repo, repoUrl, p);

    case "PullRequestEvent": {
      const pr = obj(p.pull_request);
      const number = num(pr.number) ?? num(p.number);
      const action = str(p.action) ?? "updated";
      const merged = action === "closed" && pr.merged === true;
      const verb = merged ? "Merged" : capitalize(action);
      const prTitle = str(pr.title);
      return {
        type: "pull_request",
        title: `${verb} PR #${number ?? "?"}${prTitle ? `: ${prTitle}` : ""}`,
        body: str(pr.body),
        url: str(pr.html_url) ?? (number ? `${repoUrl}/pull/${number}` : repoUrl),
        details: { action: merged ? "merged" : action, number, merged },
      };
    }

    case "PullRequestReviewEvent": {
      const pr = obj(p.pull_request);
      const review = obj(p.review);
      const number = num(pr.number);
      const state = str(review.state)?.toLowerCase().replace(/_/g, " ") ?? null;
      const prTitle = str(pr.title);
      return {
        type: "pull_request_review",
        title: `Reviewed PR #${number ?? "?"}${prTitle ? `: ${prTitle}` : ""}${state ? ` (${state})` : ""}`,
        body: str(review.body),
        url: str(review.html_url) ?? str(pr.html_url) ?? (number ? `${repoUrl}/pull/${number}` : repoUrl),
        details: { number, state },
      };
    }

    case "IssuesEvent": {
      const issue = obj(p.issue);
      const number = num(issue.number);
      const action = str(p.action) ?? "updated";
      const issueTitle = str(issue.title);
      return {
        type: "issue",
        title: `${capitalize(action)} issue #${number ?? "?"}${issueTitle ? `: ${issueTitle}` : ""}`,
        body: str(issue.body),
        url: str(issue.html_url) ?? (number ? `${repoUrl}/issues/${number}` : repoUrl),
        details: { action, number },
      };
    }

    case "IssueCommentEvent": {
      const issue = obj(p.issue);
      const comment = obj(p.comment);
      const number = num(issue.number);
      const kind = issue.pull_request ? "PR" : "issue";
      const issueTitle = str(issue.title);
      return {
        type: "comment",
        title: `Commented on ${kind} #${number ?? "?"}${issueTitle ? `: ${issueTitle}` : ""}`,
        body: str(comment.body),
        url: str(comment.html_url) ?? str(issue.html_url) ?? repoUrl,
        details: { on: kind, number },
      };
    }

    case "PullRequestReviewCommentEvent": {
      const pr = obj(p.pull_request);
      const comment = obj(p.comment);
      const number = num(pr.number);
      const prTitle = str(pr.title);
      return {
        type: "comment",
        title: `Commented on PR #${number ?? "?"} code${prTitle ? `: ${prTitle}` : ""}`,
        body: str(comment.body),
        url: str(comment.html_url) ?? str(pr.html_url) ?? repoUrl,
        details: { on: "PR review", number, path: str(comment.path) },
      };
    }

    case "CommitCommentEvent": {
      const comment = obj(p.comment);
      const sha = str(comment.commit_id);
      return {
        type: "comment",
        title: `Commented on commit ${sha ? sha.slice(0, 7) : ""}`.trim(),
        body: str(comment.body),
        url: str(comment.html_url) ?? (sha ? `${repoUrl}/commit/${sha}` : repoUrl),
        details: { on: "commit", sha },
      };
    }

    case "CreateEvent": {
      const refType = str(p.ref_type) ?? "repository";
      const ref = str(p.ref);
      return {
        type: "create",
        title: refType === "repository" ? `Created repository ${repo}` : `Created ${refType} ${ref ?? ""} in ${repo}`.replace("  ", " "),
        body: str(p.description),
        url: refType === "branch" && ref ? `${repoUrl}/tree/${ref}` : refType === "tag" && ref ? `${repoUrl}/releases/tag/${ref}` : repoUrl,
        details: { refType, ref },
      };
    }

    case "ReleaseEvent": {
      const release = obj(p.release);
      const tag = str(release.tag_name);
      const name = str(release.name);
      const action = str(p.action) ?? "published";
      return {
        type: "release",
        title: `${capitalize(action)} release ${name ?? tag ?? ""} in ${repo}`.replace("  ", " "),
        body: str(release.body),
        url: str(release.html_url) ?? (tag ? `${repoUrl}/releases/tag/${tag}` : `${repoUrl}/releases`),
        details: { action, tag },
      };
    }

    case "ForkEvent": {
      const forkee = obj(p.forkee);
      const fullName = str(forkee.full_name);
      return {
        type: "fork",
        title: `Forked ${repo}${fullName ? ` to ${fullName}` : ""}`,
        body: null,
        url: str(forkee.html_url) ?? (fullName ? `https://github.com/${fullName}` : repoUrl),
        details: { forkee: fullName },
      };
    }

    case "WatchEvent":
      return { type: "star", title: `Starred ${repo}`, body: null, url: repoUrl, details: {} };

    default: {
      // DeleteEvent, PublicEvent, MemberEvent, GollumEvent, ... kept with a generic title.
      const label = type.replace(/Event$/, "").replace(/([a-z])([A-Z])/g, "$1 $2");
      return { type: "other" satisfies ActivityType, title: `${label} in ${repo}`, body: null, url: repoUrl, details: { githubType: type } };
    }
  }
}

function normalizePush(repo: string, repoUrl: string, p: Obj): Normalized {
  const branch = str(p.ref)?.replace(/^refs\/heads\//, "") ?? null;
  const head = str(p.head);
  const before = str(p.before);
  const rawCommits = Array.isArray(p.commits) ? p.commits.map(obj) : [];

  const commits = rawCommits.slice(0, MAX_COMMITS_KEPT).map((c) => {
    const sha = str(c.sha) ?? "";
    return {
      sha,
      message: cleanText(firstLine(str(c.message)), 200) ?? "",
      url: sha ? `${repoUrl}/commit/${sha}` : repoUrl,
    };
  });

  // Prefer GitHub's own count; fall back to the commits we can see.
  const count = num(p.size) ?? num(p.distinct_size) ?? rawCommits.length;
  const where = branch ? ` to ${branch}` : "";
  const title = count > 0 ? `Pushed ${plural(count, "commit")}${where}` : `Pushed${where} in ${repo}`;

  // One commit -> link to it; several -> compare view; unknown -> head commit.
  const isZeroSha = (sha: string | null) => !sha || /^0+$/.test(sha);
  let url = repoUrl;
  if (commits.length === 1 && commits[0]!.sha) url = commits[0]!.url;
  else if (!isZeroSha(before) && head) url = `${repoUrl}/compare/${before}...${head}`;
  else if (head) url = `${repoUrl}/commit/${head}`;

  const body = rawCommits.length
    ? rawCommits.map((c) => cleanText(str(c.message), 500)).filter(Boolean).join("\n\n")
    : null;

  return { type: "push", title, body, url, details: { branch, head, commitCount: count, commits } };
}

export type CompareCommit = { sha: string; message: string };

/** The "before" and "head" SHAs of a push, taken from its compare URL. */
export function pushRange(event: NewActivityEvent): { before: string; head: string } | null {
  const m = /\/compare\/([0-9a-f]+)\.\.\.([0-9a-f]+)$/.exec(event.url ?? "");
  return m ? { before: m[1]!, head: m[2]! } : null;
}

/** True for push events whose payload had no commit list but does have a before...head range. */
export function needsCommitEnrichment(event: NewActivityEvent): boolean {
  if (event.type !== "push") return false;
  const commits = (event.details as { commits?: unknown[] }).commits;
  return (!commits || commits.length === 0) && pushRange(event) !== null;
}

/**
 * Returns a copy of a push event filled in with commits fetched separately
 * (GitHub's events API no longer includes them in push payloads).
 */
export function applyPushCommits(event: NewActivityEvent, commits: CompareCommit[]): NewActivityEvent {
  if (commits.length === 0) return event;
  const repoUrl = `https://github.com/${event.repoName}`;
  const details = event.details as { branch?: string | null };
  const kept = commits.slice(0, MAX_COMMITS_KEPT).map((c) => ({
    sha: c.sha,
    message: cleanText(firstLine(c.message), 200) ?? "",
    url: `${repoUrl}/commit/${c.sha}`,
  }));
  const where = details.branch ? ` to ${details.branch}` : "";
  return {
    ...event,
    title: `Pushed ${plural(commits.length, "commit")}${where}`,
    body: cleanText(commits.map((c) => cleanText(c.message, 500)).filter(Boolean).join("\n\n"), MAX_BODY_CHARS),
    url: commits.length === 1 ? kept[0]!.url : event.url,
    details: { ...event.details, commitCount: commits.length, commits: kept },
  };
}

/** Normalizes a list, dropping unusable events and duplicates. */
export function normalizeEvents(raws: RawGitHubEvent[]): NewActivityEvent[] {
  const seen = new Set<string>();
  const out: NewActivityEvent[] = [];
  for (const raw of raws) {
    const event = normalizeEvent(raw);
    if (event && !seen.has(event.githubEventId)) {
      seen.add(event.githubEventId);
      out.push(event);
    }
  }
  return out;
}
