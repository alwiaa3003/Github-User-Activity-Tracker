// GET /api/usage -> plan, limits and today's usage for the signed-in user.
import { enforceRateLimit, route } from "@/server/http";
import { requireUser } from "@/server/session";
import { getUsageSummary } from "@/server/usage";

export const GET = route(async (req) => {
  const { user } = await requireUser(req);
  enforceRateLimit("read", user.id);
  return Response.json(await getUsageSummary(user));
});
