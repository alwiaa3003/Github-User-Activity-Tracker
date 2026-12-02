import { ApiError } from "@google/genai";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  __setGenAiClientForTests,
  AiError,
  embedTexts,
  formatForEmbedding,
  isRetryableAiError,
  l2Normalize,
  streamText,
  suggestedRetryDelayMs,
  toAiError,
} from "./ai";

const apiError = (status: number, message = "error") => new ApiError({ status, message });

async function* chunks(...texts: string[]) {
  for (const text of texts) yield { text };
}

afterEach(() => __setGenAiClientForTests(null));

describe("error helpers", () => {
  it("retries only 429 and 5xx", () => {
    expect(isRetryableAiError(apiError(429))).toBe(true);
    expect(isRetryableAiError(apiError(503))).toBe(true);
    expect(isRetryableAiError(apiError(400))).toBe(false);
    expect(isRetryableAiError(new Error("x"))).toBe(false);
  });

  it("reads Gemini's retryDelay hint", () => {
    expect(suggestedRetryDelayMs(apiError(429, '{"retryDelay": "17s"}'))).toBe(17_000);
    expect(suggestedRetryDelayMs(apiError(429, "no hint"))).toBeNull();
    expect(suggestedRetryDelayMs(apiError(500, '"retryDelay": "17s"'))).toBeNull();
  });

  it("maps errors to friendly kinds", () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    expect(toAiError(apiError(429)).kind).toBe("rate_limited");
    expect(toAiError(apiError(400)).kind).toBe("bad_request");
    expect(toAiError(apiError(503)).kind).toBe("unavailable");
    expect(toAiError(apiError(429)).message).toMatch(/free-tier limit/);
  });
});

describe("streamText", () => {
  it("yields text chunks", async () => {
    __setGenAiClientForTests({ models: { generateContentStream: vi.fn(async () => chunks("Hello ", "world")) } });
    let out = "";
    for await (const t of await streamText({ system: "s", prompt: "p" })) out += t;
    expect(out).toBe("Hello world");
  });

  it("retries a 429 before streaming starts, then succeeds", async () => {
    vi.useFakeTimers();
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const generateContentStream = vi.fn().mockRejectedValueOnce(apiError(429, '"retryDelay": "1s"')).mockResolvedValue(chunks("ok"));
    __setGenAiClientForTests({ models: { generateContentStream } });
    const promise = streamText({ system: "s", prompt: "p" });
    await vi.advanceTimersByTimeAsync(1000);
    let out = "";
    for await (const t of await promise) out += t;
    expect(out).toBe("ok");
    expect(generateContentStream).toHaveBeenCalledTimes(2);
    vi.useRealTimers();
  });

  it("reports a persistent rate limit as a friendly AiError", async () => {
    // Suggested delay longer than our max wait -> give up immediately.
    __setGenAiClientForTests({ models: { generateContentStream: vi.fn().mockRejectedValue(apiError(429, '"retryDelay": "60s"')) } });
    await expect(streamText({ system: "s", prompt: "p" })).rejects.toMatchObject({ kind: "rate_limited" });
  });

  it("does not retry bad requests", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const generateContentStream = vi.fn().mockRejectedValue(apiError(400));
    __setGenAiClientForTests({ models: { generateContentStream } });
    await expect(streamText({ system: "s", prompt: "p" })).rejects.toBeInstanceOf(AiError);
    expect(generateContentStream).toHaveBeenCalledTimes(1);
  });
});

describe("embeddings", () => {
  it("formats task prefixes for gemini-embedding-2", () => {
    expect(formatForEmbedding("fix bug", "query")).toBe("task: search result | query: fix bug");
    expect(formatForEmbedding("fix bug", "document", "Push")).toBe("title: Push | text: fix bug");
    expect(formatForEmbedding("x", "document")).toBe("title: none | text: x");
  });

  it("normalizes vectors to length 1", () => {
    expect(l2Normalize([3, 4])).toEqual([0.6, 0.8]);
    expect(l2Normalize([0, 0])).toEqual([0, 0]);
  });

  it("sends one Content per text, in batches of 50, and checks dimensions", async () => {
    const embedContent = vi.fn(async ({ contents }: { contents: unknown[] }) => ({
      embeddings: contents.map(() => ({ values: Array.from({ length: 768 }, () => 1) })),
    }));
    __setGenAiClientForTests({ models: { embedContent } });
    const vectors = await embedTexts(Array.from({ length: 120 }, (_, i) => ({ text: `t${i}` })), "document");
    expect(vectors).toHaveLength(120);
    expect(embedContent).toHaveBeenCalledTimes(3);
    const first = embedContent.mock.calls[0]![0] as unknown as { contents: { parts: { text: string }[] }[]; config: { outputDimensionality: number } };
    expect(first.contents).toHaveLength(50);
    expect(first.contents[0]!.parts[0]!.text).toBe("title: none | text: t0");
    expect(first.config.outputDimensionality).toBe(768);
    expect(Math.hypot(...vectors[0]!)).toBeCloseTo(1);
  });

  it("rejects a response with the wrong number of vectors (e.g. one merged vector)", async () => {
    __setGenAiClientForTests({ models: { embedContent: vi.fn(async () => ({ embeddings: [{ values: new Array(768).fill(0.1) }] })) } });
    await expect(embedTexts([{ text: "a" }, { text: "b" }], "document")).rejects.toThrow(/Expected 2 embeddings/);
  });
});
