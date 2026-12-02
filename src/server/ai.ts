import "server-only";
// The ONLY module that talks to the AI provider (Google Gemini via @google/genai).
// Everything else calls the functions exported here, so switching providers
// means rewriting this one file.
//
// Free-tier friendliness: every call is retried on 429/5xx with exponential
// backoff (src/server/retry.ts). If Gemini still says "slow down", callers get
// an AiError with kind "rate_limited" and a friendly message for the UI.
import { ApiError, GoogleGenAI, type Content, type FunctionDeclaration, type Part } from "@google/genai";
import { EMBEDDING_DIMENSIONS } from "./embedding-config";
import { RetryGaveUpError, withRetry } from "./retry";

export { EMBEDDING_DIMENSIONS };

export function aiConfig() {
  return {
    apiKey: process.env.GEMINI_API_KEY ?? "",
    model: process.env.GEMINI_MODEL || "gemini-3.5-flash-lite",
    embeddingModel: process.env.GEMINI_EMBEDDING_MODEL || "gemini-embedding-2",
    /** Optional override, used by tests and local mocks. */
    baseUrl: process.env.GEMINI_BASE_URL || undefined,
  };
}

export function isAiConfigured(): boolean {
  return aiConfig().apiKey.length > 0;
}

// ---------------------------------------------------------------- errors

export type AiErrorKind = "not_configured" | "rate_limited" | "unavailable" | "bad_request";

export class AiError extends Error {
  constructor(readonly kind: AiErrorKind, message: string) {
    super(message);
    this.name = "AiError";
  }
}

const FRIENDLY: Record<AiErrorKind, string> = {
  not_configured: "AI features are not set up on this server yet (GEMINI_API_KEY is missing).",
  rate_limited: "The AI service is busy right now (free-tier limit reached). Please wait a minute and try again.",
  unavailable: "The AI service is temporarily unavailable. Please try again shortly.",
  bad_request: "The AI service rejected the request.",
};

function statusOf(err: unknown): number | null {
  return err instanceof ApiError ? err.status : null;
}

/** 429 (rate limit) and 5xx (temporary outages) are worth retrying. */
export function isRetryableAiError(err: unknown): boolean {
  const status = statusOf(err);
  return status === 429 || (status !== null && status >= 500);
}

/** Gemini puts e.g. `"retryDelay": "17s"` in 429 error details. */
export function suggestedRetryDelayMs(err: unknown): number | null {
  if (statusOf(err) !== 429 || !(err instanceof Error)) return null;
  const match = /retryDelay"?\s*:\s*"?(\d+(?:\.\d+)?)s/.exec(err.message);
  return match ? Math.ceil(Number(match[1]) * 1000) : null;
}

/** Turns SDK/network errors into an AiError with a message safe to show users. */
export function toAiError(err: unknown): AiError {
  if (err instanceof AiError) return err;
  const inner = err instanceof RetryGaveUpError ? err.lastError : err;
  const status = statusOf(inner);
  let kind: AiErrorKind = "unavailable";
  if (status === 429) kind = "rate_limited";
  else if (status !== null && status >= 400 && status < 500) kind = "bad_request";
  if (kind !== "rate_limited") console.error("Gemini error:", inner instanceof Error ? inner.message : inner);
  return new AiError(kind, FRIENDLY[kind]);
}

// ---------------------------------------------------------------- client

let client: GoogleGenAI | null = null;

function getClient(): GoogleGenAI {
  const { apiKey, baseUrl } = aiConfig();
  if (!apiKey) throw new AiError("not_configured", FRIENDLY.not_configured);
  client ??= new GoogleGenAI({
    apiKey,
    // We do our own retries (shorter waits, friendly errors), so turn off the SDK's.
    httpOptions: { baseUrl, retryOptions: { attempts: 1 }, timeout: 60_000 },
  });
  return client;
}

const retryOptions = {
  retries: 3,
  baseDelayMs: 1000,
  maxDelayMs: 15_000,
  isRetryable: isRetryableAiError,
  suggestedDelayMs: suggestedRetryDelayMs,
  onRetry: ({ attempt, delayMs }: { attempt: number; delayMs: number }) =>
    console.warn(`Gemini busy, retry ${attempt} in ${delayMs} ms`),
};

// ---------------------------------------------------------------- text generation

/**
 * Streams a text answer. Retries happen only before the first chunk arrives
 * (once text is on screen we can't take it back), so errors after that are
 * thrown from the iterator as AiError.
 */
export async function streamText(input: {
  system: string;
  prompt: string;
  maxOutputTokens?: number;
}): Promise<AsyncGenerator<string>> {
  const { model } = aiConfig();
  const ai = getClient();

  let stream: AsyncGenerator<{ text?: string }>;
  try {
    stream = await withRetry(
      () =>
        ai.models.generateContentStream({
          model,
          contents: [{ role: "user", parts: [{ text: input.prompt }] }],
          config: { systemInstruction: input.system, maxOutputTokens: input.maxOutputTokens ?? 2048 },
        }),
      retryOptions,
    );
  } catch (err) {
    throw toAiError(err);
  }

  return (async function* () {
    try {
      for await (const chunk of stream) {
        if (chunk.text) yield chunk.text;
      }
    } catch (err) {
      throw toAiError(err);
    }
  })();
}

// ---------------------------------------------------------------- embeddings

export type EmbedKind = "document" | "query";

/** gemini-embedding-2 takes the task as a text prefix instead of a taskType field. */
export function formatForEmbedding(text: string, kind: EmbedKind, title?: string): string {
  return kind === "query" ? `task: search result | query: ${text}` : `title: ${title || "none"} | text: ${text}`;
}

/** Scales a vector to length 1 (needed for some models at reduced dimensions). */
export function l2Normalize(values: number[]): number[] {
  const norm = Math.sqrt(values.reduce((sum, v) => sum + v * v, 0));
  return norm === 0 ? values : values.map((v) => v / norm);
}

/** Max texts sent in one embedding request. */
export const EMBED_BATCH_SIZE = 50;

/**
 * Embeds texts into 768-dimension vectors, one request per batch of 50.
 * Each text is its own Content object; with gemini-embedding-2, a plain list
 * of strings would be merged into ONE vector.
 */
export async function embedTexts(
  items: { text: string; title?: string }[],
  kind: EmbedKind,
): Promise<number[][]> {
  const { embeddingModel } = aiConfig();
  const ai = getClient();
  const usesTaskType = embeddingModel.includes("embedding-001");
  const vectors: number[][] = [];

  for (let i = 0; i < items.length; i += EMBED_BATCH_SIZE) {
    const batch = items.slice(i, i + EMBED_BATCH_SIZE);
    const contents: Content[] = batch.map((item) => ({
      role: "user",
      parts: [{ text: usesTaskType ? item.text : formatForEmbedding(item.text, kind, item.title) }],
    }));

    let response;
    try {
      response = await withRetry(
        () =>
          ai.models.embedContent({
            model: embeddingModel,
            contents,
            config: {
              outputDimensionality: EMBEDDING_DIMENSIONS,
              ...(usesTaskType ? { taskType: kind === "query" ? "RETRIEVAL_QUERY" : "RETRIEVAL_DOCUMENT" } : {}),
            },
          }),
        retryOptions,
      );
    } catch (err) {
      throw toAiError(err);
    }

    const embeddings = response.embeddings ?? [];
    if (embeddings.length !== batch.length) {
      throw new AiError("unavailable", `Expected ${batch.length} embeddings, got ${embeddings.length}.`);
    }
    for (const e of embeddings) {
      const values = e.values ?? [];
      if (values.length !== EMBEDDING_DIMENSIONS) {
        throw new AiError("unavailable", `Expected ${EMBEDDING_DIMENSIONS}-dimension embeddings, got ${values.length}.`);
      }
      vectors.push(l2Normalize(values));
    }
  }
  return vectors;
}

// ---------------------------------------------------------------- function calling (chat agent)

export type ToolDeclaration = { name: string; description: string; parameters: Record<string, unknown> };
export type ChatTurn = Content;
export type ToolCall = { id?: string; name: string; args: Record<string, unknown> };

/** What one model step produced: streamed text, tool calls, and the raw turn to keep in history. */
export type ModelStep = { text: string; toolCalls: ToolCall[]; modelTurn: ChatTurn };

/**
 * Runs one step of a function-calling conversation, streaming text deltas to
 * `onText`. The model's full turn is returned unchanged (it can contain
 * "thought signatures" that must be sent back exactly as received).
 */
export async function runModelStep(input: {
  system: string;
  history: ChatTurn[];
  tools: ToolDeclaration[];
  onText: (delta: string) => void;
}): Promise<ModelStep> {
  const { model } = aiConfig();
  const ai = getClient();
  const functionDeclarations: FunctionDeclaration[] = input.tools.map((t) => ({
    name: t.name,
    description: t.description,
    parametersJsonSchema: t.parameters,
  }));

  let stream;
  try {
    stream = await withRetry(
      () =>
        ai.models.generateContentStream({
          model,
          contents: input.history,
          config: {
            systemInstruction: input.system,
            // With no tools (the forced final step) the field is left out entirely.
            ...(functionDeclarations.length ? { tools: [{ functionDeclarations }] } : {}),
            maxOutputTokens: 4096,
          },
        }),
      retryOptions,
    );
  } catch (err) {
    throw toAiError(err);
  }

  const parts: Part[] = [];
  let text = "";
  try {
    for await (const chunk of stream) {
      for (const part of chunk.candidates?.[0]?.content?.parts ?? []) {
        parts.push(part);
        if (part.text && !part.thought) {
          text += part.text;
          input.onText(part.text);
        }
      }
    }
  } catch (err) {
    throw toAiError(err);
  }

  const toolCalls: ToolCall[] = parts
    .filter((p) => p.functionCall?.name)
    .map((p) => ({ id: p.functionCall!.id, name: p.functionCall!.name!, args: (p.functionCall!.args ?? {}) as Record<string, unknown> }));

  return { text, toolCalls, modelTurn: { role: "model", parts } };
}

/** Builds the user turn that returns tool results to the model. */
export function toolResultsTurn(results: { call: ToolCall; output: unknown }[]): ChatTurn {
  return {
    role: "user",
    parts: results.map(({ call, output }) => ({
      functionResponse: { id: call.id, name: call.name, response: { result: output } },
    })),
  };
}

/** Test hook: lets unit tests inject a fake client. */
export function __setGenAiClientForTests(fake: unknown): void {
  client = fake as GoogleGenAI | null;
}
