// GET    /api/profiles/:login -> dashboard data (profile, events, stats)
// DELETE /api/profiles/:login -> stop tracking (deletes its stored events)
import { profileParams } from "@/lib/validation";
import { db } from "@/server/db";
import { enforceRateLimit, HttpError, parseParams, route } from "@/server/http";
import { getDashboard } from "@/server/profiles-service";
import { requireUser } from "@/server/session";

type Ctx = RouteContext<"/api/profiles/[login]">;

export const GET = route<Ctx>(async (req, ctx) => {
  const { user } = await requireUser(req);
  enforceRateLimit("read", user.id);
  const { login } = parseParams(await ctx.params, profileParams);

  const data = await getDashboard(user.id, login);
  if (!data) throw new HttpError(404, `You are not tracking "${login}" yet.`, "not_tracked");
  return Response.json(data);
});

export const DELETE = route<Ctx>(async (req, ctx) => {
  const { user } = await requireUser(req);
  enforceRateLimit("read", user.id);
  const { login } = parseParams(await ctx.params, profileParams);

  const profile = await db.profiles.getProfileByLogin(user.id, login);
  if (!profile) throw new HttpError(404, `You are not tracking "${login}".`, "not_tracked");
  await db.profiles.deleteProfile(user.id, profile.id);
  return new Response(null, { status: 204 });
});
