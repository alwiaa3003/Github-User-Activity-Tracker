"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { apiFetch, errorMessage } from "@/lib/api-client";
import type { PlanId } from "@/lib/plans";

// Upgrade button (BILLING STUB: the API answers 501) and, in development only,
// buttons to switch plans so the limits can be tried out.

export function BillingActions({ plan, devSwitch }: { plan: PlanId; devSwitch: boolean }) {
  const router = useRouter();
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function upgrade() {
    setBusy(true);
    try {
      await apiFetch("/api/billing/checkout", { method: "POST" });
    } catch (err) {
      setMessage(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function switchPlan(next: PlanId) {
    setBusy(true);
    try {
      await apiFetch("/api/billing/dev-plan", { method: "POST", body: JSON.stringify({ plan: next }) });
      setMessage(`Plan switched to ${next} (development only).`);
      router.refresh();
    } catch (err) {
      setMessage(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-3">
      {plan === "free" && (
        <button type="button" onClick={upgrade} disabled={busy} className="rounded-md bg-zinc-900 px-4 py-2 text-sm font-medium text-white hover:bg-zinc-700 disabled:opacity-50 dark:bg-white dark:text-zinc-900 dark:hover:bg-zinc-200">
          Upgrade to Pro
        </button>
      )}
      {devSwitch && (
        <div className="flex flex-wrap items-center gap-2 rounded-md border border-dashed border-amber-400 p-3 text-sm">
          <span className="text-amber-800 dark:text-amber-300">Dev only:</span>
          <button type="button" disabled={busy || plan === "free"} onClick={() => switchPlan("free")} className="rounded border border-zinc-300 px-2 py-1 disabled:opacity-40 dark:border-zinc-700">Use Free</button>
          <button type="button" disabled={busy || plan === "pro"} onClick={() => switchPlan("pro")} className="rounded border border-zinc-300 px-2 py-1 disabled:opacity-40 dark:border-zinc-700">Use Pro</button>
        </div>
      )}
      {message && <p role="status" className="text-sm text-zinc-700 dark:text-zinc-300">{message}</p>}
    </div>
  );
}
