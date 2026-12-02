import { describe, expect, it } from "vitest";
import type { UserRow } from "../db/types";
import { SourceRegistry } from "./sources";
import { AGENT_TOOLS, runTool } from "./tools";

const ctx = {
  user: { id: "u1", github_id: "1", login: "me", name: null, email: null, avatar_url: null, plan: "free", created_at: new Date(), updated_at: new Date() } satisfies UserRow,
  githubToken: null,
  sources: new SourceRegistry(),
};

describe("agent tools", () => {
  it("exposes the three tools with JSON schemas", () => {
    expect(AGENT_TOOLS.map((t) => t.name)).toEqual(["search_activity", "fetch_github_activity", "compare_users"]);
    for (const t of AGENT_TOOLS) {
      expect(t.parameters).toMatchObject({ type: "object", required: expect.any(Array) });
      expect(t.description.length).toBeGreaterThan(20);
    }
  });

  it("rejects unknown tools and invalid arguments without running anything", async () => {
    expect(await runTool("drop_tables", {}, ctx)).toEqual({ ok: false, output: { error: 'Unknown tool "drop_tables".' } });

    const badUser = await runTool("fetch_github_activity", { username: "../../etc/passwd" }, ctx);
    expect(badUser.ok).toBe(false);
    expect(JSON.stringify(badUser.output)).toMatch(/Invalid arguments: username/);

    const tooMany = await runTool("compare_users", { usernames: ["a", "b", "c", "d", "e"] }, ctx);
    expect(JSON.stringify(tooMany.output)).toMatch(/usernames/);

    const noQuery = await runTool("search_activity", { limit: 3 }, ctx);
    expect(JSON.stringify(noQuery.output)).toMatch(/query/);
  });
});
