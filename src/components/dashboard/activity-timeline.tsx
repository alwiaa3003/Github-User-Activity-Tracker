"use client";

import { useState } from "react";
import type { ActivityEvent } from "@/lib/api-types";
import { ACTIVITY_LABELS, dayLabel, timeAgo } from "@/lib/format";

// Newest-first list of events, grouped by day. GitHub text is rendered as plain
// text (React escapes it), never as HTML.

function groupByDay(events: ActivityEvent[]): { day: string; events: ActivityEvent[] }[] {
  const groups = new Map<string, ActivityEvent[]>();
  for (const e of events) {
    const key = new Date(e.occurredAt).toDateString();
    groups.set(key, [...(groups.get(key) ?? []), e]);
  }
  return [...groups.values()].map((list) => ({ day: dayLabel(list[0]!.occurredAt), events: list }));
}

const PAGE_SIZE = 25;

export function ActivityTimeline({ events }: { events: ActivityEvent[] }) {
  const [visible, setVisible] = useState(PAGE_SIZE);

  if (events.length === 0) {
    return (
      <p className="text-sm text-zinc-500 dark:text-zinc-400">
        No public activity in the last 90 days. GitHub only keeps recent events.
      </p>
    );
  }

  return (
    <div>
    <ol className="space-y-6">
      {groupByDay(events.slice(0, visible)).map((group) => (
        <li key={group.day}>
          <h3 className="mb-2 text-xs font-medium uppercase tracking-wide text-zinc-500 dark:text-zinc-400">{group.day}</h3>
          <ul className="space-y-2 border-l border-zinc-200 pl-4 dark:border-zinc-800">
            {group.events.map((e) => (
              <li key={e.id} className="relative">
                <span className="absolute top-2 -left-[21px] h-2 w-2 rounded-full bg-zinc-400 dark:bg-zinc-600" aria-hidden="true" />
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm">
                  <span className="rounded bg-zinc-100 px-1.5 py-0.5 text-xs font-medium text-zinc-700 dark:bg-zinc-800 dark:text-zinc-300">
                    {ACTIVITY_LABELS[e.type] ?? e.type}
                  </span>
                  {e.url ? (
                    <a href={e.url} target="_blank" rel="noopener noreferrer" className="font-medium hover:underline">
                      {e.title}
                    </a>
                  ) : (
                    <span className="font-medium">{e.title}</span>
                  )}
                </div>
                <div className="mt-0.5 text-xs text-zinc-500 dark:text-zinc-400">
                  <a href={`https://github.com/${e.repoName}`} target="_blank" rel="noopener noreferrer" className="hover:underline">
                    {e.repoName}
                  </a>{" "}
                  · <time dateTime={e.occurredAt}>{timeAgo(e.occurredAt)}</time>
                </div>
                {e.body && (
                  <p className="mt-1 line-clamp-2 text-sm whitespace-pre-line text-zinc-600 dark:text-zinc-400">{e.body}</p>
                )}
              </li>
            ))}
          </ul>
        </li>
      ))}
    </ol>
    {visible < events.length && (
      <button
        type="button"
        onClick={() => setVisible((v) => v + PAGE_SIZE)}
        className="mt-4 rounded-md border border-zinc-300 px-3 py-1.5 text-sm hover:bg-zinc-100 dark:border-zinc-700 dark:hover:bg-zinc-800"
      >
        Show more ({events.length - visible} left)
      </button>
    )}
    </div>
  );
}
