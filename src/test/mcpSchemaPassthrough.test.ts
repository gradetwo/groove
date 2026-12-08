import { describe, it, expect } from "vitest";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { createServer } from "../../mcp/server";
type ToolResult = { content?: Array<{ type: string; text?: string }>; isError?: boolean };
async function withMcp<T>(
  run: (call: (name: string, args: Record<string, unknown>) => Promise<any>) => Promise<T>
): Promise<T> {
  const server = createServer();
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: "groove-schema-passthrough", version: "1.0.0" });
  await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);
  const call = async (name: string, args: Record<string, unknown>) => {
    const result = (await client.callTool({ name, arguments: args })) as ToolResult;
    const first = result.content?.[0];
    const text = first && first.type === "text" ? first.text ?? "" : "";
    if (result.isError) throw new Error(`${name} failed: ${text}`);
    return JSON.parse(text);
  };
  try {
    return await run(call);
  } finally {
    await client.close();
    await server.close();
  }
}
describe("MCP · the tool boundary keeps what it is given", () => {
  it("an arrangement keeps the lyric it was given", async () => {
    await withMcp(async (call) => {
      const arrangement = await call("create_arrangement", { blankKind: "synth" });
      const trackId = String((arrangement.tracks ?? [])[0]?.id ?? "track-1");
      const sung = await call("set_arrangement_vocal_melody", { arrangementId: arrangement.arrangementId, trackId, syllables: ["能", "够"], tones: [2, 4], pitches: [60, 64] });
      expect(sung.syllables.filter(Boolean).map((record: any) => record.syllable)).toEqual(["能", "够"]);
      expect(sung.notes.map((note: any) => note.pitch)).toEqual([60, 64]);
      expect(sung.arrangementId).toBe(arrangement.arrangementId);
      expect(sung.trackId).toBe(trackId);
    });
  });
  it("still rejects a genuinely wrong value rather than passing it through", async () => {
    await withMcp(async (call) => {
      const arrangement = await call("create_arrangement", { blankKind: "synth" });
      const trackId = String((arrangement.tracks ?? [])[0]?.id ?? "track-1");
      await expect(call("set_arrangement_track_pan", { arrangementId: arrangement.arrangementId, trackId, pan: 4 })).rejects.toThrow(/pan|less than|invalid/i);
    });
  });
});
