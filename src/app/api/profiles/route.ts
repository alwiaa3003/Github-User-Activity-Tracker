// GET  /api/profiles          -> the signed-in user's tracked profiles
// POST /api/profiles {username} -> fetch that GitHub user's activity and store it
import type { RefreshProfileResponse } from "@/lib/api-types";
import { createProfileBody } from "@/lib/validation";
import { db } from "@/server/db";
import { toProfileSummary } from "@/server/dto";
import { enforceRateLimit, parseBody, route } from "@/server/http";
import { refreshProfile } from "@/server/profiles-service";
import { requireUser } from "@/server/session";

export const GET = route(async (req) => {
  const { user } = await requireUser(req);
  enforceRateLimit("read", user.id);
  const profiles = await db.profiles.listProfiles(user.id);
  return Response.json({ profiles: profiles.map(toProfileSummary) });
});

export const POST = route(async (req) => {
  const { user, githubToken } = await requireUser(req);
  enforceRateLimit("github", user.id);
  const { username } = await parseBody(req, createProfileBody);

  const result = await refreshProfile(user, username, { githubToken });

  const body: RefreshProfileResponse = {
    profile: toProfileSummary(result.profile),
    created: result.created,
    fetched: result.fetched,
    inserted: result.inserted,
  };
  return Response.json(body, { status: result.created ? 201 : 200 });
});
