// JSON shapes returned by the API. Shared by route handlers and the browser UI.
// Dates are ISO strings because JSON has no Date type.

export type ActivityTypeName =
  | "push"
  | "pull_request"
  | "pull_request_review"
  | "issue"
  | "comment"
  | "create"
  | "release"
  | "fork"
  | "star"
  | "other";

export type ProfileSummary = {
  id: string;
  login: string;
  name: string | null;
  avatarUrl: string | null;
  htmlUrl: string | null;
  bio: string | null;
  publicRepos: number | null;
  followers: number | null;
  languages: Record<string, number>;
  lastFetchedAt: string | null;
};

export type ActivityEvent = {
  id: string;
  type: ActivityTypeName;
  repoName: string;
  title: string;
  body: string | null;
  url: string | null;
  occurredAt: string;
};

export type DashboardData = {
  profile: ProfileSummary;
  events: ActivityEvent[];
  stats: {
    total: number;
    byType: Record<string, number>;
    topRepos: { repo: string; count: number }[];
    /** Weeks start on Monday (UTC); `week` is YYYY-MM-DD. */
    weekly: { week: string; count: number }[];
  };
};

export type RefreshProfileResponse = {
  profile: ProfileSummary;
  created: boolean;
  fetched: number;
  inserted: number;
};

export type ApiErrorBody = { error: { code: string; message: string } };
