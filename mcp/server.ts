#!/usr/bin/env node
import { z } from "zod";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import type { RequestHandlerExtra } from "@modelcontextprotocol/sdk/shared/protocol.js";
import type { ServerNotification, ServerRequest } from "@modelcontextprotocol/sdk/types.js";
import { PROMPTS, RESOURCES, TOOLS, failure, json } from "./registry";
import { installRendererLifecycle } from "./render/worker";
import { unknownArguments } from "./toolKit";
import { createRenderProgress } from "./render/progress";
import { installStdioGuards } from "./stdioChannel";
const VERSION = process.env.GROOVE_MCP_VERSION || "1.0.0";
export function createServer(): McpServer {
  const server = new McpServer(
    { name: "groove-lab", version: VERSION },
    {
      instructions: [
        "Groove Lab is a genre library and an arrangement studio: 159 genres with their real material, a v2 arrangement",
        "surface (tracks, notes, instruments, takes, mixing), exporters (WAV/MP3/MIDI/MusicXML/Ableton/Logic) and audio measurement.",
        "",
        "Typical flow: search_genres or list_genres → get_genre (the recorded facts) → create_arrangement (seed from the genre)",
        "→ add_arrangement_track / add_arrangement_notes (compose) → render_arrangement and export_* (hand it to a human).",
        "",
        "Everything except the render tools runs without a browser. The library is read-only: create_arrangement makes a new",
        "arrangement and never edits a genre.",
      ].join("\n"),
    }
  );
  for (const tool of TOOLS) {
    server.registerTool(
      tool.name,
      {
        title: tool.title,
        description: tool.description,
        inputSchema: tool.inputSchema,
        annotations: { readOnlyHint: tool.readOnly, destructiveHint: !tool.readOnly, openWorldHint: false },
      },
      async (args: Record<string, unknown>, extra: RequestHandlerExtra<ServerRequest, ServerNotification>) => {
        try {
          if (process.env.GROOVE_TRACE_PROGRESS === "1") {
            console.error(`PROGRESS-TRACE token=${String(extra?._meta?.progressToken)} tool=${String((args as { __tool?: unknown }).__tool ?? "")}`);
          }
          const progress = createRenderProgress(extra?._meta?.progressToken, (token, value, total, message) => {
            if (process.env.GROOVE_TRACE_PROGRESS === "1") console.error(`PROGRESS-SEND token=${String(token)} value=${value} total=${String(total)}`);
            void extra .sendNotification({ method: "notifications/progress", params: { progressToken: token, progress: value, ...(total !== undefined ? { total } : {}), message } })
              .catch((error: unknown) => {
                if (process.env.GROOVE_TRACE_PROGRESS === "1") console.error("PROGRESS-SEND-FAILED", error);
              });
          });
          const context = { ...(progress ? { progress } : {}) };
          const result = await tool.handler(args ?? {}, context);
          if (result && typeof result === "object" && "content" in (result as Record<string, unknown>)) {
            return result as { content: Array<{ type: "text"; text: string }> };
          }
          const unknown = unknownArguments(tool.inputSchema, (args ?? {}) as Record<string, unknown>);
          if (unknown.length === 0) return json(result);
          const warned =
            result && typeof result === "object"
              ? { ...(result as Record<string, unknown>), unknownArgs: unknown, unknownArgsNote: `this tool does not declare ${unknown.join(", ")} — those arguments were ignored` }
              : { result, unknownArgs: unknown, unknownArgsNote: `${tool.name} does not declare ${unknown.join(", ")} — those arguments were ignored` };
          return json(warned);
        } catch (error) {
          return failure(`${tool.name} failed: ${(error as Error).message}`);
        }
      }
    );
  }
  for (const resource of RESOURCES) {
    server.registerResource(
      resource.name,
      resource.uri,
      { title: resource.name, description: resource.description, mimeType: resource.mimeType },
      async (uri: URL) => {
        const id = uri.pathname?.replace(/^\//, "") || uri.hostname;
        return { contents: [{ uri: uri.href, mimeType: resource.mimeType, text: resource.read(id) }] };
      }
    );
  }
  for (const prompt of PROMPTS) {
    server.registerPrompt(
      prompt.name,
      {
        title: prompt.title,
        description: prompt.description,
        argsSchema: Object.fromEntries(
          prompt.arguments.map((argument) => [argument.name, argument.required ? z.string().describe(argument.description) : z.string().optional().describe(argument.description)])
        ),
      },
      (args) => ({ messages: [{ role: "user" as const, content: { type: "text" as const, text: prompt.build((args ?? {}) as Record<string, string>) } }] })
    );
  }
  return server;
}
async function main(): Promise<void> {
  const server = createServer();
  const protocol = installStdioGuards();
  const transport = new StdioServerTransport(process.stdin, protocol);
  installRendererLifecycle();
  await server.connect(transport);
  console.error(`groove-lab MCP server ready (${TOOLS.length} tools, ${RESOURCES.length} resources, ${PROMPTS.length} prompts)`);
}
const isEntryPoint = process.argv[1] && import.meta.url.endsWith(process.argv[1].split("/").pop() ?? "");
if (isEntryPoint || process.env.GROOVE_MCP_FORCE_MAIN === "1") {
  const job = process.env.GROOVE_SPAN_JOB;
  if (process.env.GROOVE_SELF_AB === "1") {
    import("./render/spanRunner")
      .then(({ runSelfAb }) => runSelfAb())
      .then(() => process.exit(0))
      .catch((error) => {
        console.error(error);
        process.exit(1);
      });
  } else if (process.env.GROOVE_ANALYSIS_JOB) {
    import("./render/analysisJob")
      .then(({ runAnalysisJob }) => runAnalysisJob())
      .then(() => process.exit(0))
      .catch((error) => {
        console.error(error);
        process.exit(1);
      });
  } else if (job) {
    import("./render/spanRunner")
      .then(({ runSpanJob }) => runSpanJob(job))
      .then(() => process.exit(0))
      .catch((error) => {
        console.error(error);
        process.exit(1);
      });
  } else {
    main().catch((error) => {
      console.error(error);
      process.exit(1);
    });
  }
}
