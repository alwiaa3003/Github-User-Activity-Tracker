// GET    /api/conversations/:id -> its messages (oldest first)
// DELETE /api/conversations/:id -> delete it and its messages
import type { ChatMessage } from "@/lib/api-types";
import { uuidParam } from "@/lib/validation";
import { db } from "@/server/db";
import { enforceRateLimit, HttpError, parseParams, route } from "@/server/http";
import { requireUser } from "@/server/session";

type Ctx = RouteContext<"/api/conversations/[id]">;

export const GET = route<Ctx>(async (req, ctx) => {
  const { user } = await requireUser(req);
  enforceRateLimit("read", user.id);
  const { id } = parseParams(await ctx.params, uuidParam);

  const conversation = await db.conversations.getConversation(user.id, id);
  if (!conversation) throw new HttpError(404, "Conversation not found.", "not_found");
  const rows = await db.messages.listMessages(user.id, id);
  const messages: ChatMessage[] = rows.map((m) => ({
    id: m.id,
    role: m.role,
    content: m.content,
    citations: m.citations,
    createdAt: m.created_at.toISOString(),
  }));
  return Response.json({ conversation: { id: conversation.id, title: conversation.title }, messages });
});

export const DELETE = route<Ctx>(async (req, ctx) => {
  const { user } = await requireUser(req);
  enforceRateLimit("read", user.id);
  const { id } = parseParams(await ctx.params, uuidParam);
  if (!(await db.conversations.deleteConversation(user.id, id))) throw new HttpError(404, "Conversation not found.", "not_found");
  return new Response(null, { status: 204 });
});
