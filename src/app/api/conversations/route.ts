// GET /api/conversations -> the signed-in user's chats, newest first.
import type { ConversationSummary } from "@/lib/api-types";
import { db } from "@/server/db";
import { enforceRateLimit, route } from "@/server/http";
import { requireUser } from "@/server/session";

export const GET = route(async (req) => {
  const { user } = await requireUser(req);
  enforceRateLimit("read", user.id);
  const rows = await db.conversations.listConversations(user.id);
  const conversations: ConversationSummary[] = rows.map((c) => ({ id: c.id, title: c.title, updatedAt: c.updated_at.toISOString() }));
  return Response.json({ conversations });
});
