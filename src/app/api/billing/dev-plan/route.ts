// POST /api/billing/dev-plan { plan: "free" | "pro" }
// DEVELOPMENT ONLY: switch your own plan to try the limits. Returns 404 in production builds.
import { z } from "zod";
import { devPlanSwitchEnabled, setPlanFromBilling } from "@/server/billing";
import { enforceRateLimit, HttpError, parseBody, route } from "@/server/http";
import { requireUser } from "@/server/session";

const body = z.object({ plan: z.enum(["free", "pro"]) });

export const POST = route(async (req) => {
  if (!devPlanSwitchEnabled()) throw new HttpError(404, "Not found.", "not_found");
  const { user } = await requireUser(req);
  enforceRateLimit("read", user.id);
  const { plan } = await parseBody(req, body);
  await setPlanFromBilling(user.id, plan);
  return Response.json({ plan });
});
