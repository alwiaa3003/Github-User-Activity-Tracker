// The chat agent's function-calling loop:
//
//   1. send the conversation + tool list to the model
//   2. if it asks for tools, run them and send the results back, go to 1
//   3. when it answers with text only, we're done
//
// It stops after MAX_STEPS rounds of tools; the final round is sent without
// tools so the model must answer with what it has. The model step and the tool
// runner are passed in as parameters, which keeps this file free of I/O and
// easy to unit-test.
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
      history: [...turns], // a snapshot: later pushes don't change what this step saw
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

    // Run all requested tools (in parallel) and return every result in one turn.
    const results = await Promise.all(
      step.toolCalls.map(async (call) => {
        emit({ type: "tool", name: call.name, status: "start", args: call.args });
        const { output, ok } = await deps.runTool(call, sources);
        emit({ type: "tool", name: call.name, status: ok ? "done" : "error" });
        return { call, output };
      }),
    );
    turns.push(toolResultsTurn(results));

    // Text written before a tool call ("Let me look that up") stays on screen; separate it from what follows.
    if (answer && !answer.endsWith("\n")) {
      answer += "\n\n";
      emit({ type: "text", delta: "\n\n" });
    }
  }
  /* c8 ignore next */
  throw new Error("unreachable");
}
