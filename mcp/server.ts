import { loadEnvConfig } from "@next/env";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { SourceRegistry } from "@/server/agent/sources";
import { AGENT_TOOLS, runTool } from "@/server/agent/tools";
import { db, getPool } from "@/server/db";

const log = (...args: unknown[]) => console.error("[mcp]", ...args);

async function main() {
  loadEnvConfig(process.cwd(), false, { info: () => {}, error: log });

  const login = process.env.MCP_USER_LOGIN?.trim();
  if (!login) throw new Error("Set MCP_USER_LOGIN (your GitHub username in this app) in .env or the MCP client config.");
  const user = await db.users.getUserByLogin(login);
  if (!user) throw new Error(`No app user "${login}". Sign in to the web app with GitHub once, then restart the MCP server.`);
  const githubToken = process.env.GITHUB_TOKEN?.trim() || null;

  const server = new McpServer({ name: "github-user-activity-tracker", version: "0.1.0" });

  for (const tool of AGENT_TOOLS) {
    server.registerTool(
      tool.name,
      { title: tool.name.replace(/_/g, " "), description: tool.description, inputSchema: tool.input },
      async (args) => {
        const sources = new SourceRegistry();
        const { output, ok } = await runTool(tool.name, args, { user, githubToken, sources });
        const body = { ...(output as object), sources: sources.all() };
        return { content: [{ type: "text" as const, text: JSON.stringify(body, null, 2) }], isError: !ok };
      },
    );
  }

  await server.connect(new StdioServerTransport());
  log(`ready: ${AGENT_TOOLS.length} tools, acting as app user "${user.login}" (${user.plan} plan)`);

  const shutdown = async () => {
    await server.close().catch(() => {});
    await getPool().end().catch(() => {});
    process.exit(0);
  };
  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
}

main().catch(async (err: unknown) => {
  log("failed to start:", err instanceof Error ? err.message : err);
  await getPool().end().catch(() => {});
  process.exit(1);
});
