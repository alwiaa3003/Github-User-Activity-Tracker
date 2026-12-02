import "server-only";
import { chatLimitMessage, checkProfileLimit, limitsFor, nextUtcMidnight, profileLimitMessage, PLANS, type UsageSummary } from "@/lib/plans";
import { db } from "./db";
import type { UserRow } from "./db/types";
import { HttpError } from "./http";

export async function assertCanAddProfile(user: UserRow): Promise<void> {
  const count = await db.profiles.countProfiles(user.id);
  if (!checkProfileLimit(user.plan, count).allowed) {
    throw new HttpError(403, profileLimitMessage(user.plan), "plan_limit_profiles");
  }
}

export async function consumeChatMessage(user: UserRow): Promise<number> {
  const count = await db.usage.incrementIfBelow(user.id, "chat_message", limitsFor(user.plan).chatMessagesPerDay);
  if (count === null) {
    const seconds = Math.ceil((nextUtcMidnight().getTime() - Date.now()) / 1000);
    throw new HttpError(429, chatLimitMessage(user.plan), "plan_limit_chat", { "Retry-After": String(seconds) });
  }
  return count;
}

export async function refundChatMessage(user: UserRow): Promise<void> {
  await db.usage.decrement(user.id, "chat_message");
}

export async function getUsageSummary(user: UserRow): Promise<UsageSummary> {
  const [profiles, chatMessagesToday] = await Promise.all([
    db.profiles.countProfiles(user.id),
    db.usage.getTodayCount(user.id, "chat_message"),
  ]);
  return {
    plan: user.plan,
    planName: PLANS[user.plan].name,
    limits: limitsFor(user.plan),
    usage: { profiles, chatMessagesToday },
    resetsAt: nextUtcMidnight().toISOString(),
  };
}
