// Converts stored chat messages into model turns (pure, testable).
import type { ChatTurn } from "../ai";
import type { MessageRow } from "../db/types";
import { stripCitationMarkers } from "./sources";

/** How many earlier messages are sent back to the model as context. */
export const HISTORY_MESSAGES = 20;

export function historyFromMessages(rows: Pick<MessageRow, "role" | "content">[]): ChatTurn[] {
  return rows.slice(-HISTORY_MESSAGES).map((m) => ({
    role: m.role === "assistant" ? "model" : "user",
    // Old [n] numbers referred to that turn's sources; drop them so the model doesn't reuse them.
    parts: [{ text: m.role === "assistant" ? stripCitationMarkers(m.content) : m.content }],
  }));
}

/** A short conversation title from the first question. */
export function titleFrom(message: string): string {
  const flat = message.replace(/\s+/g, " ").trim();
  return flat.length > 60 ? `${flat.slice(0, 57)}…` : flat;
}
