import { redirect } from "next/navigation";
import { auth } from "@/auth";
import { BillingActions } from "@/components/billing-actions";
import { PLANS, type PlanId } from "@/lib/plans";
import { devPlanSwitchEnabled } from "@/server/billing";
import { db } from "@/server/db";
import { getUsageSummary } from "@/server/usage";

// Plan & usage page. Billing itself is a stub (see src/server/billing.ts).
export default async function BillingPage() {
  const session = await auth();
  const user = session?.user?.id ? await db.users.getUserById(session.user.id) : null;
  if (!user) redirect("/signin?callbackUrl=/billing");
  const usage = await getUsageSummary(user);

  return (
    <main className="mx-auto w-full max-w-4xl flex-1 space-y-6 px-4 py-8">
      <div>
        <h1 className="text-2xl font-semibold">Plan & usage</h1>
        <p className="text-sm text-zinc-600 dark:text-zinc-400">
          You are on the <strong>{usage.planName}</strong> plan. Daily limits reset at midnight UTC.
        </p>
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        {(Object.keys(PLANS) as PlanId[]).map((id) => {
          const p = PLANS[id];
          const current = id === user.plan;
          return (
            <div key={id} className={`rounded-lg border bg-white p-5 dark:bg-zinc-900 ${current ? "border-zinc-900 dark:border-zinc-200" : "border-zinc-200 dark:border-zinc-800"}`}>
              <div className="flex items-baseline justify-between">
                <h2 className="text-lg font-semibold">{p.name}</h2>
                {current && <span className="rounded-full bg-zinc-900 px-2 py-0.5 text-xs text-white dark:bg-zinc-100 dark:text-zinc-900">Current</span>}
              </div>
              <p className="mt-1 text-sm text-zinc-600 dark:text-zinc-400">{p.price}</p>
              <ul className="mt-4 space-y-1 text-sm">
                <li>{p.limits.profiles} tracked GitHub profiles</li>
                <li>{p.limits.chatMessagesPerDay} chat messages per day</li>
                <li>AI summaries and semantic search</li>
                <li>MCP access (Claude Desktop)</li>
              </ul>
            </div>
          );
        })}
      </div>

      <div className="rounded-lg border border-zinc-200 bg-white p-5 dark:border-zinc-800 dark:bg-zinc-900">
        <h2 className="mb-2 text-sm font-medium">Today</h2>
        <p className="text-sm tabular-nums">
          Tracked profiles: {usage.usage.profiles} / {usage.limits.profiles} · Chat messages: {usage.usage.chatMessagesToday} / {usage.limits.chatMessagesPerDay}
        </p>
      </div>

      <p className="rounded-md border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900 dark:border-amber-800 dark:bg-amber-950 dark:text-amber-200">
        Billing is a placeholder: no payment provider is connected yet, and nothing is ever charged.
      </p>
      <BillingActions plan={user.plan} devSwitch={devPlanSwitchEnabled()} />
    </main>
  );
}
