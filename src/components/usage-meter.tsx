"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { apiFetch } from "@/lib/api-client";
import type { UsageSummary } from "@/lib/plans";

// Small "plan + usage" box. Other components call notifyUsageChanged() after
// actions that use quota, and every meter on the page refreshes.

const EVENT = "usage-changed";

export function notifyUsageChanged() {
  window.dispatchEvent(new Event(EVENT));
}

function Meter({ label, used, limit }: { label: string; used: number; limit: number }) {
  const pct = Math.min(100, (used / Math.max(1, limit)) * 100);
  const full = used >= limit;
  return (
    <div>
      <div className="flex justify-between text-xs">
        <span>{label}</span>
        <span className={`tabular-nums ${full ? "font-semibold text-red-700 dark:text-red-400" : "text-zinc-500 dark:text-zinc-400"}`}>
          {used} / {limit}
        </span>
      </div>
      <div className="mt-1 h-1.5 rounded-full bg-zinc-200 dark:bg-zinc-800" role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={limit} aria-valuenow={used}>
        <div className={`h-1.5 rounded-full ${full ? "bg-red-600" : "bg-[var(--chart-bar)]"}`} style={{ width: `${pct}%` }} />
      </div>
    </div>
  );
}

export function UsageMeter() {
  const [usage, setUsage] = useState<UsageSummary | null>(null);

  useEffect(() => {
    let cancelled = false;
    const load = () =>
      apiFetch<UsageSummary>("/api/usage")
        .then((u) => !cancelled && setUsage(u))
        .catch(() => {});
    void load();
    window.addEventListener(EVENT, load);
    return () => {
      cancelled = true;
      window.removeEventListener(EVENT, load);
    };
  }, []);

  if (!usage) return null;
  return (
    <div className="space-y-2 rounded-lg border border-zinc-200 bg-white p-3 dark:border-zinc-800 dark:bg-zinc-900">
      <div className="flex items-center justify-between text-xs">
        <span className="font-medium">{usage.planName} plan</span>
        {usage.plan === "free" && <Link href="/billing" className="text-sky-700 hover:underline dark:text-sky-400">Upgrade</Link>}
      </div>
      <Meter label="Tracked profiles" used={usage.usage.profiles} limit={usage.limits.profiles} />
      <Meter label="Chat messages today" used={usage.usage.chatMessagesToday} limit={usage.limits.chatMessagesPerDay} />
    </div>
  );
}
