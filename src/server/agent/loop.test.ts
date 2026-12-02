import { describe, expect, it, vi } from "vitest";
import type { ModelStep, ToolCall } from "../ai";
import { MAX_STEPS, runAgent, type AgentDeps, type AgentEvent } from "./loop";
import type { SourceRegistry } from "./sources";

// A scripted fake model: each call returns the next step.
function scripted(steps: { text?: string; calls?: ToolCall[] }[]): AgentDeps["step"] {
  let i = 0;
  return vi.fn(async ({ onText }) => {
    const s = steps[Math.min(i++, steps.length - 1)]!;
    if (s.text) onText(s.text);
    const parts = [...(s.text ? [{ text: s.text }] : []), ...(s.calls ?? []).map((c) => ({ functionCall: { name: c.name, args: c.args } }))];
    return { text: s.text ?? "", toolCalls: s.calls ?? [], modelTurn: { role: "model", parts } } satisfies ModelStep;
  });
}

const fakeEvent = (id: string) => ({ id, title: `PR ${id}`, url: `https://github.com/o/r/pull/${id}`, repoName: "o/r", occurredAt: new Date() });

describe("runAgent", () => {
  it("answers directly when no tools are needed", async () => {
    const events: AgentEvent[] = [];
    const result = await runAgent({ system: "s", tools: [], step: scripted([{ text: "Hello!" }]), runTool: vi.fn() }, [], "hi", (e) => events.push(e));
    expect(result).toMatchObject({ text: "Hello!", citations: [], steps: 1 });
    expect(events).toEqual([{ type: "text", delta: "Hello!" }]);
  });

  it("runs tools, feeds results back, and returns only real citations", async () => {
    const runTool = vi.fn(async (call: ToolCall, sources: SourceRegistry) => {
      const ref = sources.add(fakeEvent("42"));
      return { ok: true, output: { results: [{ ref, title: "PR 42" }], query: call.args.query } };
    });
    const step = scripted([
      { calls: [{ id: "c1", name: "search_activity", args: { query: "parser" } }] },
      { text: "They fixed the parser [1]. Also [7]." },
    ]);
    const events: AgentEvent[] = [];
    const result = await runAgent({ system: "s", tools: [], step, runTool }, [], "what changed?", (e) => events.push(e));

    expect(result.steps).toBe(2);
    expect(result.citations).toEqual([{ n: 1, eventId: "42", url: "https://github.com/o/r/pull/42", title: "PR 42" }]);
    expect(events.filter((e) => e.type === "tool")).toEqual([
      { type: "tool", name: "search_activity", status: "start", args: { query: "parser" } },
      { type: "tool", name: "search_activity", status: "done" },
    ]);

    // The second model call saw the tool result as a functionResponse.
    const secondHistory = (step as ReturnType<typeof vi.fn>).mock.calls[1]![0].history;
    const last = secondHistory.at(-1);
    expect(last.role).toBe("user");
    expect(last.parts[0].functionResponse).toMatchObject({ id: "c1", name: "search_activity", response: { result: { query: "parser" } } });
  });

  it("returns every parallel tool result in one turn", async () => {
    const runTool = vi.fn(async (call: ToolCall) => ({ ok: true, output: { name: call.name } }));
    const step = scripted([
      { calls: [{ name: "search_activity", args: {} }, { name: "compare_users", args: {} }] },
      { text: "done" },
    ]);
    await runAgent({ system: "s", tools: [], step, runTool }, [], "q", () => {});
    const turn = (step as ReturnType<typeof vi.fn>).mock.calls[1]![0].history.at(-1);
    expect(turn.parts).toHaveLength(2);
  });

  it("stops after MAX_STEPS tool rounds and forces a final answer without tools", async () => {
    const runTool = vi.fn(async () => ({ ok: true, output: {} }));
    const loopForever = scripted([...Array.from({ length: MAX_STEPS }, () => ({ calls: [{ name: "search_activity", args: {} }] })), { text: "Best effort answer." }]);
    const result = await runAgent({ system: "s", tools: [{ name: "search_activity", description: "", parameters: {} }], step: loopForever, runTool }, [], "q", () => {});
    expect(result.text).toBe("Best effort answer.");
    expect(runTool).toHaveBeenCalledTimes(MAX_STEPS);
    const lastCall = (loopForever as ReturnType<typeof vi.fn>).mock.calls.at(-1)![0];
    expect(lastCall.tools).toEqual([]);
  });

  it("reports tool failures and still finishes", async () => {
    const runTool = vi.fn(async () => ({ ok: false, output: { error: "not tracked" } }));
    const events: AgentEvent[] = [];
    const result = await runAgent({ system: "s", tools: [], step: scripted([{ calls: [{ name: "compare_users", args: {} }] }, { text: "I could not find them." }]), runTool }, [], "q", (e) => events.push(e));
    expect(events).toContainEqual({ type: "tool", name: "compare_users", status: "error" });
    expect(result.text).toBe("I could not find them.");
  });

  it("gives a fallback message if the model says nothing", async () => {
    const result = await runAgent({ system: "s", tools: [], step: scripted([{}]), runTool: vi.fn() }, [], "q", () => {});
    expect(result.text).toMatch(/couldn't come up with an answer/);
  });
});
