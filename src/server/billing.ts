import "server-only";
// ============================================================================
// BILLING STUB: nothing here charges anyone or talks to a payment provider.
// ============================================================================
//
// To add real billing later (e.g. Stripe):
//   1. createCheckoutSession(): create a hosted checkout session for the Pro
//      price and return its URL (put the provider's secret key in an env var).
//   2. Add a webhook route (POST /api/billing/webhook) that verifies the
//      provider's signature and calls setPlanFromBilling() when a subscription
//      starts, renews, or is cancelled.
//   3. Store the provider's customer/subscription ids on the user (new migration).
//
// Until then, plans can only be changed in local development (see
// POST /api/billing/dev-plan) or directly in the database.
import type { PlanId } from "@/lib/plans";
import { db } from "./db";
import { HttpError } from "./http";

/** STUB: would create a payment page for (user, plan) and return its URL. */
export async function createCheckoutSession(): Promise<never> {
  throw new HttpError(501, "Billing isn't set up yet. Pro upgrades are coming soon.", "billing_not_implemented");
}

/** Called by a (future) payment webhook once a subscription changes. */
export async function setPlanFromBilling(userId: string, plan: PlanId): Promise<void> {
  await db.users.setUserPlan(userId, plan);
}

/** The dev-only plan switch is available outside production builds only. */
export function devPlanSwitchEnabled(): boolean {
  return process.env.NODE_ENV !== "production";
}
