// POST /api/billing/checkout -> BILLING STUB: always 501 until a payment provider is added.
import { createCheckoutSession } from "@/server/billing";
import { enforceRateLimit, route } from "@/server/http";
import { requireUser } from "@/server/session";

export const POST = route(async (req) => {
  const { user } = await requireUser(req);
  enforceRateLimit("read", user.id);
  return createCheckoutSession();
});
