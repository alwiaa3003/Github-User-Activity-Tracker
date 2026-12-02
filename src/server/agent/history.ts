import type { ChatTurn } from "../ai";
import type { MessageRow } from "../db/types";
import { stripCitationMarkers } from "./sources";

export const HISTORY_MESSAGES = 20;

export function historyFromMessages(rows: Pick<MessageRow, "role" | "content">[]): ChatTurn[] {
  return rows.slice(-HISTORY_MESSAGES).map((m) => ({
    role: m.role === "assistant" ? "model" : "user",
    parts: [{ text: m.role === "assistant" ? stripCitationMarkers(m.content) : m.content }],
  }));
}

export function titleFrom(message: string): string {
  const flat = message.replace(/\s+/g, " ").trim();
  return flat.length > 60 ? `${flat.slice(0, 57)}…` : flat;
}
