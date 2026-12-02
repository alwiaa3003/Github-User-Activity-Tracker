// POST /api/search { query, username?, limit? } -> the signed-in user's most relevant stored events.
import { searchBody } from "@/lib/validation";
import { db } from "@/server/db";
import { enforceRateLimit, HttpError, parseBody, route } from "@/server/http";
import { searchActivity } from "@/server/rag";
import { requireUser } from "@/server/session";

export const POST = route(async (req) => {
  const { user } = await requireUser(req);
  enforceRateLimit("ai", user.id);
  const { query, username, limit } = await parseBody(req, searchBody);

  let profileIds: string[] | undefined;
  if (username) {
    const profile = await db.profiles.getProfileByLogin(user.id, username);
    if (!profile) throw new HttpError(404, `You are not tracking "${username}" yet.`, "not_tracked");
    profileIds = [profile.id];
  }

  const { hits, mode } = await searchActivity(user.id, query, { profileIds, limit });
  return Response.json({
    mode,
    results: hits.map((h) => ({
      id: h.id,
      login: h.login,
      type: h.type,
      repoName: h.repo_name,
      title: h.title,
      url: h.url,
      occurredAt: h.occurred_at.toISOString(),
      similarity: h.similarity,
    })),
  });
});
