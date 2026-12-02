import type { Citation } from "@/server/db/types";
import { toolResultsTurn, type ChatTurn, type ModelStep, type ToolCall, type ToolDeclaration } from "../ai";
import { SourceRegistry } from "./sources";

export const MAX_STEPS = 5;

export type AgentEvent =
  | { type: "text"; delta: string }
  | { type: "tool"; name: string; status: "start" | "done" | "error"; args?: unknown };

export type AgentDeps = {
  system: string;
  tools: ToolDeclaration[];
  step: (input: { system: string; history: ChatTurn[]; tools: ToolDeclaration[]; onText: (delta: string) => void }) => Promise<ModelStep>;
  runTool: (call: ToolCall, sources: SourceRegistry) => Promise<{ output: unknown; ok: boolean }>;
};

export type AgentResult = { text: string; citations: Citation[]; steps: number };

export async function runAgent(
  deps: AgentDeps,
  history: ChatTurn[],
  userMessage: string,
  emit: (event: AgentEvent) => void,
): Promise<AgentResult> {
  const sources = new SourceRegistry();
  const turns: ChatTurn[] = [...history, { role: "user", parts: [{ text: userMessage }] }];
  let answer = "";

  for (let stepNo = 1; stepNo <= MAX_STEPS + 1; stepNo++) {
    const isFinal = stepNo > MAX_STEPS;
    const step = await deps.step({
      system: deps.system,
      history: [...turns],
      tools: isFinal ? [] : deps.tools,
      onText: (delta) => {
        answer += delta;
        emit({ type: "text", delta });
      },
    });
    turns.push(step.modelTurn);

    if (step.toolCalls.length === 0 || isFinal) {
      const text = answer.trim() || "Sorry, I couldn't come up with an answer. Please try rephrasing your question.";
      return { text, citations: sources.citationsFor(text), steps: stepNo };
    }

    const results = await Promise.all(
      step.toolCalls.map(async (call) => {
        emit({ type: "tool", name: call.name, status: "start", args: call.args });
        const { output, ok } = await deps.runTool(call, sources);
        emit({ type: "tool", name: call.name, status: ok ? "done" : "error" });
        return { call, output };
      }),
    );
    turns.push(toolResultsTurn(results));

    if (answer && !answer.endsWith("\n")) {
      answer += "\n\n";
      emit({ type: "text", delta: "\n\n" });
    }
  }
  throw new Error("unreachable");
}
