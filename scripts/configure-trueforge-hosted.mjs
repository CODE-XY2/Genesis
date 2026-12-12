#!/usr/bin/env node
/**
 * Idempotent Stage 4 Hosted TrueForge + Genesis Agent Registry configurator.
 * Preserves standalone SQLite TrueForge (:8790) untouched; targets hosted runtime (TRUEFORGE_BASE_URL).
 */
import process from "node:process";
import { loadValidatedEnv } from "../apps/api/dist/config/env.js";
import { createDbClient, createDbPool } from "../packages/database/dist/index.js";
import { GenesisTrueForgeAdapter } from "../apps/api/dist/services/trueforge-adapter.js";
import { syncSevenAgentsWithRegistry } from "../apps/api/dist/services/agent-runtime.js";

async function main() {
  const env = loadValidatedEnv();
  const pool = createDbPool(env.DATABASE_URL);
  const db = createDbClient(pool);

  try {
    const adapter = new GenesisTrueForgeAdapter({
      baseUrl: env.TRUEFORGE_BASE_URL,
      apiKey: env.TRUEFORGE_API_KEY,
    });

    const health = await adapter.checkHealth();
    const provider = await adapter.upsertOllamaLocalProvider(env.OLLAMA_BASE_URL);

    if (env.GENESIS_MCP_AUTH_TOKEN) {
      await adapter.upsertRemoteMcpServer({
        name: "genesis-mcp",
        url: env.GENESIS_MCP_URL,
        description: "Authenticated project-scoped Genesis Research Lab MCP server",
        bearerToken: env.GENESIS_MCP_AUTH_TOKEN,
      });
    }

    await adapter.upsertRemoteMcpServer({
      name: "exa",
      url: "https://mcp.exa.ai/mcp",
      description: "Exa complementary literature and web search MCP",
    });

    await adapter.upsertRemoteMcpServer({
      name: "parallel-web",
      url: "https://search.parallel.ai/mcp",
      description: "Parallel Web primary search MCP",
    });

    await adapter.upsertRemoteMcpServer({
      name: "deepwiki",
      url: "https://mcp.deepwiki.com/mcp",
      description: "DeepWiki repository documentation MCP",
    });

    const externalSet = new Set(["exa", "parallel-web"]);
    const synced = await syncSevenAgentsWithRegistry(db, adapter, {
      attachGenesisMcp: Boolean(env.GENESIS_MCP_AUTH_TOKEN),
      attachedExternalMcpNames: externalSet,
      enableWebSearchRuntime: false,
    });

    console.log(
      JSON.stringify(
        {
          trueforgeHealth: health,
          modelProvider: provider,
          agentsConfigured: synced,
        },
        null,
        2,
      ),
    );
  } finally {
    await pool.end();
  }
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : String(err));
  process.exit(1);
});
