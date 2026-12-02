import "server-only";
import { query } from "./pool";
import type { Citation, MessageRole, MessageRow } from "./types";

// messages has no user_id column; ownership is checked through the parent
// conversation in every query.

/**
 * Appends a message and bumps the conversation's updated_at.
 * Returns null if the conversation does not exist or belongs to someone else.
 */
export async function addMessage(
  userId: string,
  conversationId: string,
  role: MessageRole,
  content: string,
  citations: Citation[] = [],
): Promise<MessageRow | null> {
  const rows = await query<MessageRow>(
    `WITH owned AS (
       UPDATE conversations SET updated_at = now()
       WHERE id = $2 AND user_id = $1
       RETURNING id
     )
     INSERT INTO messages (conversation_id, role, content, citations)
     SELECT owned.id, $3, $4, $5::jsonb FROM owned
     RETURNING *`,
    [userId, conversationId, role, content, JSON.stringify(citations)],
  );
  return rows[0] ?? null;
}

/** Oldest-first messages of one conversation owned by userId. */
export async function listMessages(
  userId: string,
  conversationId: string,
  limit = 200,
): Promise<MessageRow[]> {
  return query<MessageRow>(
    `SELECT m.* FROM messages m
     JOIN conversations c ON c.id = m.conversation_id
     WHERE c.user_id = $1 AND m.conversation_id = $2
     ORDER BY m.created_at ASC
     LIMIT $3`,
    [userId, conversationId, limit],
  );
}
