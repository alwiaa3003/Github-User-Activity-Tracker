// Plans and their limits. Shared by the API (enforcement) and the UI (display).
// Pure functions only, so they are easy to test.

export type PlanId = "free" | "pro";

export type PlanLimits = {
  /** Max GitHub profiles tracked at the same time. */
  profiles: number;
  /** Max chat messages sent per UTC day. */
  chatMessagesPerDay: number;
};

export const PLANS: Record<PlanId, { name: string; price: string; limits: PlanLimits }> = {
  free: { name: "Free", price: "$0", limits: { profiles: 5, chatMessagesPerDay: 20 } },
  // BILLING STUB: Pro can't be bought yet (see src/server/billing.ts).
  pro: { name: "Pro", price: "$9 / month (coming soon)", limits: { profiles: 50, chatMessagesPerDay: 500 } },
};

export function limitsFor(plan: PlanId): PlanLimits {
  return PLANS[plan]?.limits ?? PLANS.free.limits;
}

export type LimitCheck = { allowed: boolean; used: number; limit: number };

/** Can the user start tracking one more profile? */
export function checkProfileLimit(plan: PlanId, trackedCount: number): LimitCheck {
  const limit = limitsFor(plan).profiles;
  return { allowed: trackedCount < limit, used: trackedCount, limit };
}

/** Can the user send another chat message today? */
export function checkChatLimit(plan: PlanId, sentToday: number): LimitCheck {
  const limit = limitsFor(plan).chatMessagesPerDay;
  return { allowed: sentToday < limit, used: sentToday, limit };
}

/** When daily counters reset: the next midnight UTC. */
export function nextUtcMidnight(now: Date = new Date()): Date {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1));
}

export function profileLimitMessage(plan: PlanId): string {
  const { profiles } = limitsFor(plan);
  return plan === "free"
    ? `The Free plan tracks up to ${profiles} profiles. Remove one, or upgrade to Pro for more.`
    : `Your plan tracks up to ${profiles} profiles. Remove one to add another.`;
}

export function chatLimitMessage(plan: PlanId): string {
  const { chatMessagesPerDay } = limitsFor(plan);
  return `You've used all ${chatMessagesPerDay} chat messages for today on the ${PLANS[plan].name} plan. The limit resets at midnight UTC${plan === "free" ? ", or upgrade to Pro" : ""}.`;
}

/** Usage numbers returned by GET /api/usage. */
export type UsageSummary = {
  plan: PlanId;
  planName: string;
  limits: PlanLimits;
  usage: { profiles: number; chatMessagesToday: number };
  resetsAt: string;
};
