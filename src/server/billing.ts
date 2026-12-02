import "server-only";
import type { PlanId } from "@/lib/plans";
import { db } from "./db";
import { HttpError } from "./http";

export async function createCheckoutSession(): Promise<never> {
  throw new HttpError(501, "Billing isn't set up yet. Pro upgrades are coming soon.", "billing_not_implemented");
}

export async function setPlanFromBilling(userId: string, plan: PlanId): Promise<void> {
  await db.users.setUserPlan(userId, plan);
}

export function devPlanSwitchEnabled(): boolean {
  return process.env.NODE_ENV !== "production";
}
