import "server-only";
import { query } from "./pool";
import type { ConversationRow } from "./types";

export async function createConversation(
  userId: string,
  title = "New conversation",
): Promise<ConversationRow> {
  const rows = await query<ConversationRow>(
    "INSERT INTO conversations (user_id, title) VALUES ($1, $2) RETURNING *",
    [userId, title],
  );
  return rows[0]!;
}

export async function getConversation(
  userId: string,
  conversationId: string,
): Promise<ConversationRow | null> {
  const rows = await query<ConversationRow>(
    "SELECT * FROM conversations WHERE user_id = $1 AND id = $2",
    [userId, conversationId],
  );
  return rows[0] ?? null;
}

export async function listConversations(userId: string, limit = 50): Promise<ConversationRow[]> {
  return query<ConversationRow>(
    "SELECT * FROM conversations WHERE user_id = $1 ORDER BY updated_at DESC LIMIT $2",
    [userId, limit],
  );
}

export async function renameConversation(
  userId: string,
  conversationId: string,
  title: string,
): Promise<ConversationRow | null> {
  const rows = await query<ConversationRow>(
    "UPDATE conversations SET title = $3 WHERE user_id = $1 AND id = $2 RETURNING *",
    [userId, conversationId, title],
  );
  return rows[0] ?? null;
}

export async function deleteConversation(userId: string, conversationId: string): Promise<boolean> {
  const rows = await query<{ id: string }>(
    "DELETE FROM conversations WHERE user_id = $1 AND id = $2 RETURNING id",
    [userId, conversationId],
  );
  return rows.length > 0;
}
