// POST /api/chat { conversationId?, message } -> NDJSON stream of ChatStreamEvent lines.
//
// Flow: check auth/limits -> save the user's message -> run the agent loop
// (streaming text and tool status) -> save the answer with its citations.
import type { ChatStreamEvent } from "@/lib/api-types";
import { chatBody } from "@/lib/validation";
import { AiError, isAiConfigured, runModelStep } from "@/server/ai";
import { aiErrorToHttp } from "@/server/ai-http";
import { historyFromMessages, titleFrom } from "@/server/agent/history";
import { runAgent } from "@/server/agent/loop";
import { AGENT_TOOLS, runTool } from "@/server/agent/tools";
import { db } from "@/server/db";
import { enforceRateLimit, HttpError, parseBody, route } from "@/server/http";
import { agentSystemPrompt } from "@/server/prompts";
import { requireUser } from "@/server/session";
import { consumeChatMessage, refundChatMessage } from "@/server/usage";

// Tool calls (GitHub fetches, embeddings) can take a while.
export const maxDuration = 60;

export const POST = route(async (req) => {
  const { user, githubToken } = await requireUser(req);
  enforceRateLimit("ai", user.id);
  const { conversationId, message } = await parseBody(req, chatBody);
  if (!isAiConfigured()) throw aiErrorToHttp(new AiError("not_configured", "AI features are not set up on this server yet (GEMINI_API_KEY is missing)."));

  // An existing conversation must belong to this user.
  const existing = conversationId ? await db.conversations.getConversation(user.id, conversationId) : null;
  if (conversationId && !existing) throw new HttpError(404, "Conversation not found.", "not_found");

  // Plan limit: counts this message (atomically), or 429 if today's allowance is used up.
  // Checked before anything is written, so a blocked message leaves no trace.
  await consumeChatMessage(user);

  const conversation = existing ?? (await db.conversations.createConversation(user.id, titleFrom(message)));

  const previous = await db.messages.listMessages(user.id, conversation.id);
  await db.messages.addMessage(user.id, conversation.id, "user", message);
  const tracked = await db.profiles.listProfiles(user.id);

  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const send = (event: ChatStreamEvent) => controller.enqueue(encoder.encode(`${JSON.stringify(event)}\n`));
      send({ type: "conversation", id: conversation.id, title: conversation.title });

      try {
        const result = await runAgent(
          {
            system: agentSystemPrompt(new Date(), tracked.map((p) => p.login)),
            tools: AGENT_TOOLS.map(({ name, description, parameters }) => ({ name, description, parameters })),
            step: runModelStep,
            runTool: (call, sources) => runTool(call.name, call.args, { user, githubToken, sources }),
          },
          historyFromMessages(previous),
          message,
          (event) => {
            if (event.type === "text") send({ type: "text", delta: event.delta });
            else send({ type: "tool", name: event.name, status: event.status });
          },
        );
        const saved = await db.messages.addMessage(user.id, conversation.id, "assistant", result.text, result.citations);
        send({ type: "done", messageId: saved?.id ?? "", citations: result.citations });
      } catch (err) {
        const message = err instanceof AiError ? err.message : "Something went wrong while answering. Please try again.";
        if (!(err instanceof AiError)) console.error("Chat failed:", err);
        // No answer was produced, so this message shouldn't count toward the daily limit.
        await refundChatMessage(user).catch(() => {});
        send({ type: "error", code: err instanceof AiError ? `ai_${err.kind}` : "internal", message });
      } finally {
        controller.close();
      }
    },
  });

  return new Response(stream, {
    headers: { "Content-Type": "application/x-ndjson; charset=utf-8", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" },
  });
});
