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

export type ChatCitation = { n: number; eventId: string; url: string | null; title: string };

export type ChatMessage = {
  id: string;
  role: "user" | "assistant";
  content: string;
  citations: ChatCitation[];
  createdAt: string;
};

export type ConversationSummary = { id: string; title: string; updatedAt: string };

/** One line of the POST /api/chat NDJSON stream. */
export type ChatStreamEvent =
  | { type: "conversation"; id: string; title: string }
  | { type: "tool"; name: string; status: "start" | "done" | "error" }
  | { type: "text"; delta: string }
  | { type: "done"; messageId: string; citations: ChatCitation[] }
  | { type: "error"; code: string; message: string };
