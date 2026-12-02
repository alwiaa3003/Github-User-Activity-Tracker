// Small display formatters used by the UI. Dates are shown in the viewer's locale.

const numberFormat = new Intl.NumberFormat("en-US");

export function formatNumber(n: number | null | undefined): string {
  return n === null || n === undefined ? "—" : numberFormat.format(n);
}

/** "3h ago", "2d ago", or a date for anything older than a week. */
export function timeAgo(iso: string, now: Date = new Date()): string {
  const then = new Date(iso);
  const seconds = Math.round((now.getTime() - then.getTime()) / 1000);
  if (seconds < 60) return "just now";
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.round(hours / 24);
  if (days < 7) return `${days}d ago`;
  return then.toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
}

/** "Mon, Nov 17" — used for timeline day headings. */
export function dayLabel(iso: string): string {
  return new Date(iso).toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" });
}

/** "Nov 17" for a YYYY-MM-DD week start (interpreted as UTC). */
export function weekLabel(yyyyMmDd: string): string {
  return new Date(`${yyyyMmDd}T00:00:00Z`).toLocaleDateString(undefined, { month: "short", day: "numeric", timeZone: "UTC" });
}

export const ACTIVITY_LABELS: Record<string, string> = {
  push: "Push",
  pull_request: "Pull request",
  pull_request_review: "Review",
  issue: "Issue",
  comment: "Comment",
  create: "Create",
  release: "Release",
  fork: "Fork",
  star: "Star",
  other: "Other",
};
