import type { ActivityTypeName } from "@/lib/api-types";

export type Plan = "free" | "pro";

export type UserRow = {
  id: string;
  github_id: string;
  login: string;
  name: string | null;
  email: string | null;
  avatar_url: string | null;
  plan: Plan;
  created_at: Date;
  updated_at: Date;
};

export type GithubProfileRow = {
  id: string;
  user_id: string;
  github_id: string;
  login: string;
  name: string | null;
  avatar_url: string | null;
  html_url: string | null;
  bio: string | null;
  public_repos: number | null;
  followers: number | null;
  languages: Record<string, number>;
  last_fetched_at: Date | null;
  created_at: Date;
  updated_at: Date;
};

export type ActivityType = ActivityTypeName;

export type ActivityEventRow = {
  id: string;
  user_id: string;
  profile_id: string;
  github_event_id: string;
  type: ActivityType;
  repo_name: string;
  title: string;
  body: string | null;
  url: string | null;
  occurred_at: Date;
  details: Record<string, unknown>;
  created_at: Date;
};

export type ConversationRow = {
  id: string;
  user_id: string;
  title: string;
  created_at: Date;
  updated_at: Date;
};

export type MessageRole = "user" | "assistant";

export type Citation = {
  n: number;
  eventId: string;
  url: string | null;
  title: string;
};

export type UsageMetric = "chat_message";

export type UsageCounterRow = {
  user_id: string;
  metric: UsageMetric;
  day: Date;
  count: number;
};

export type MessageRow = {
  id: string;
  conversation_id: string;
  role: MessageRole;
  content: string;
  citations: Citation[];
  created_at: Date;
};
