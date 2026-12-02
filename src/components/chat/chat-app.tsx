"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { apiFetch, errorMessage, streamNdjson } from "@/lib/api-client";
import type { ChatMessage, ChatStreamEvent, ConversationSummary } from "@/lib/api-types";
import { CHAT_MESSAGE_MAX_CHARS } from "@/lib/validation";
import { notifyUsageChanged, UsageMeter } from "@/components/usage-meter";
import { CitationList, MessageContent } from "./message-content";

// Chat page: conversation list on the left, messages and composer on the right.
// Answers stream in as NDJSON events from POST /api/chat.

const TOOL_LABELS: Record<string, string> = {
  search_activity: "Searching activity",
  fetch_github_activity: "Fetching from GitHub",
  compare_users: "Comparing developers",
};

const SUGGESTIONS = [
  "What did they work on last week?",
  "Which repositories were they most active in this month?",
  "Summarise their recent pull requests.",
];

type ToolStatus = { name: string; status: "start" | "done" | "error" };

export function ChatApp({ initialConversationId }: { initialConversationId: string | null }) {
  const router = useRouter();
  const [conversations, setConversations] = useState<ConversationSummary[]>([]);
  const [conversationId, setConversationId] = useState<string | null>(initialConversationId);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState("");
  const [streaming, setStreaming] = useState(false);
  const [tools, setTools] = useState<ToolStatus[]>([]);
  const [error, setError] = useState<string | null>(null);
  const bottomRef = useRef<HTMLDivElement>(null);
  const localId = useRef(0);

  const loadConversations = useCallback(async () => {
    const res = await apiFetch<{ conversations: ConversationSummary[] }>("/api/conversations");
    setConversations(res.conversations);
  }, []);

  // Initial load (state is set only inside the fetch callbacks).
  useEffect(() => {
    let cancelled = false;
    apiFetch<{ conversations: ConversationSummary[] }>("/api/conversations")
      .then((res) => !cancelled && setConversations(res.conversations))
      .catch((err) => !cancelled && setError(errorMessage(err)));
    if (initialConversationId) {
      apiFetch<{ messages: ChatMessage[] }>(`/api/conversations/${initialConversationId}`)
        .then((res) => !cancelled && setMessages(res.messages))
        .catch((err) => !cancelled && setError(errorMessage(err)));
    }
    return () => {
      cancelled = true;
    };
  }, [initialConversationId]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [messages, tools]);

  async function openConversation(id: string | null) {
    if (streaming) return;
    setError(null);
    setTools([]);
    setConversationId(id);
    router.replace(id ? `/chat?c=${id}` : "/chat", { scroll: false });
    if (!id) {
      setMessages([]);
      return;
    }
    try {
      const res = await apiFetch<{ messages: ChatMessage[] }>(`/api/conversations/${id}`);
      setMessages(res.messages);
    } catch (err) {
      setError(errorMessage(err));
    }
  }

  async function deleteConversation(id: string) {
    if (!window.confirm("Delete this conversation?")) return;
    try {
      await apiFetch(`/api/conversations/${id}`, { method: "DELETE" });
      if (id === conversationId) await openConversation(null);
      await loadConversations();
    } catch (err) {
      setError(errorMessage(err));
    }
  }

  async function send(text: string) {
    const message = text.trim();
    if (!message || streaming) return;
    setInput("");
    setError(null);
    setTools([]);
    setStreaming(true);

    // Temporary ids until the server's ids arrive.
    const n = ++localId.current;
    const assistantId = `pending-assistant-${n}`;
    setMessages((m) => [
      ...m,
      { id: `pending-user-${n}`, role: "user", content: message, citations: [], createdAt: "" },
      { id: assistantId, role: "assistant", content: "", citations: [], createdAt: "" },
    ]);
    const updateAssistant = (fn: (msg: ChatMessage) => ChatMessage) =>
      setMessages((m) => m.map((msg) => (msg.id === assistantId ? fn(msg) : msg)));

    try {
      await streamNdjson<ChatStreamEvent>("/api/chat", { message, conversationId: conversationId ?? undefined }, (event) => {
        switch (event.type) {
          case "conversation":
            if (event.id !== conversationId) {
              setConversationId(event.id);
              router.replace(`/chat?c=${event.id}`, { scroll: false });
            }
            break;
          case "tool":
            setTools((t) => {
              const others = t.filter((x) => !(x.name === event.name && x.status === "start"));
              return [...others, { name: event.name, status: event.status }];
            });
            break;
          case "text":
            updateAssistant((msg) => ({ ...msg, content: msg.content + event.delta }));
            break;
          case "done":
            updateAssistant((msg) => ({ ...msg, id: event.messageId || msg.id, citations: event.citations }));
            break;
          case "error":
            setError(event.message);
            break;
        }
      });
      await loadConversations();
    } catch (err) {
      setError(errorMessage(err));
      // Remove the empty assistant bubble if nothing arrived.
      setMessages((m) => m.filter((msg) => msg.id !== assistantId || msg.content));
    } finally {
      setStreaming(false);
      notifyUsageChanged();
    }
  }

  return (
    <div className="mx-auto grid w-full max-w-6xl flex-1 gap-6 px-4 py-6 md:grid-cols-[240px_1fr]">
      <aside className="space-y-2">
        <button
          type="button"
          onClick={() => openConversation(null)}
          className="w-full rounded-md bg-zinc-900 px-3 py-2 text-sm font-medium text-white hover:bg-zinc-700 dark:bg-white dark:text-zinc-900 dark:hover:bg-zinc-200"
        >
          New chat
        </button>
        <ul className="space-y-1">
          {conversations.map((c) => (
            <li key={c.id} className={`group flex items-center rounded-md ${c.id === conversationId ? "bg-zinc-200/70 dark:bg-zinc-800" : "hover:bg-zinc-100 dark:hover:bg-zinc-900"}`}>
              <button type="button" onClick={() => openConversation(c.id)} className="min-w-0 flex-1 truncate px-2 py-1.5 text-left text-sm">
                {c.title}
              </button>
              <button type="button" onClick={() => deleteConversation(c.id)} className="px-2 text-zinc-500 opacity-0 group-hover:opacity-100 hover:text-red-700 focus:opacity-100" aria-label={`Delete ${c.title}`}>
                ×
              </button>
            </li>
          ))}
        </ul>
        <UsageMeter />
      </aside>

      <section className="flex min-h-[70vh] min-w-0 flex-col rounded-lg border border-zinc-200 bg-white dark:border-zinc-800 dark:bg-zinc-900">
        <div className="flex-1 space-y-4 overflow-y-auto p-4" aria-live="polite">
          {messages.length === 0 && (
            <div className="mx-auto max-w-md py-12 text-center">
              <h1 className="text-lg font-semibold">Ask about the developers you track</h1>
              <p className="mt-1 text-sm text-zinc-600 dark:text-zinc-400">
                Answers come from their stored GitHub activity, with numbered links to the real commits and PRs.
              </p>
              <div className="mt-4 flex flex-col gap-2">
                {SUGGESTIONS.map((s) => (
                  <button key={s} type="button" onClick={() => send(s)} className="rounded-md border border-zinc-300 px-3 py-2 text-sm hover:bg-zinc-100 dark:border-zinc-700 dark:hover:bg-zinc-800">
                    {s}
                  </button>
                ))}
              </div>
            </div>
          )}

          {messages.map((m) =>
            m.role === "user" ? (
              <div key={m.id} className="ml-auto max-w-[85%] rounded-lg bg-zinc-900 px-3 py-2 text-sm whitespace-pre-wrap text-white dark:bg-zinc-100 dark:text-zinc-900">
                {m.content}
              </div>
            ) : (
              <div key={m.id} className="max-w-[90%] rounded-lg border border-zinc-200 px-3 py-2 dark:border-zinc-800">
                {m.content ? <MessageContent text={m.content} citations={m.citations} /> : <p className="text-sm text-zinc-500">Thinking…</p>}
                <CitationList citations={m.citations} />
              </div>
            ),
          )}

          {tools.length > 0 && (
            <ul className="flex flex-wrap gap-2 text-xs" aria-label="Tool activity">
              {tools.map((t, i) => (
                <li key={`${t.name}-${i}`} className="rounded-full border border-zinc-200 px-2 py-0.5 text-zinc-600 dark:border-zinc-700 dark:text-zinc-400">
                  {t.status === "start" ? "⏳" : t.status === "done" ? "✓" : "⚠"} {TOOL_LABELS[t.name] ?? t.name}
                </li>
              ))}
            </ul>
          )}
          {error && <p role="alert" className="rounded-md border border-red-300 bg-red-50 px-3 py-2 text-sm text-red-800 dark:border-red-900 dark:bg-red-950 dark:text-red-200">{error}</p>}
          <div ref={bottomRef} />
        </div>

        <form
          className="flex gap-2 border-t border-zinc-200 p-3 dark:border-zinc-800"
          onSubmit={(e) => {
            e.preventDefault();
            void send(input);
          }}
        >
          <textarea
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                void send(input);
              }
            }}
            rows={2}
            maxLength={CHAT_MESSAGE_MAX_CHARS}
            placeholder='e.g. "Compare torvalds and gaearon over the last 30 days"'
            aria-label="Message"
            className="min-w-0 flex-1 resize-none rounded-md border border-zinc-300 bg-white px-3 py-2 text-sm outline-none focus:border-zinc-500 dark:border-zinc-700 dark:bg-zinc-950"
          />
          <button type="submit" disabled={streaming || !input.trim()} className="self-end rounded-md bg-zinc-900 px-4 py-2 text-sm font-medium text-white hover:bg-zinc-700 disabled:opacity-50 dark:bg-white dark:text-zinc-900 dark:hover:bg-zinc-200">
            {streaming ? "…" : "Send"}
          </button>
        </form>
      </section>
    </div>
  );
}
