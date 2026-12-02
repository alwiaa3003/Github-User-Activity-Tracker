// GET /api/me — the signed-in user's public account details.
import { enforceRateLimit, route } from "@/server/http";
import { requireUser } from "@/server/session";

export const GET = route(async (req) => {
  const { user } = await requireUser(req);
  enforceRateLimit("read", user.id);
  return Response.json({
    user: { id: user.id, login: user.login, name: user.name, avatarUrl: user.avatar_url, plan: user.plan },
  });
});
