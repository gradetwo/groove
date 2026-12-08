import { describe, expect, it } from "vitest";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { createServer } from "../../mcp/server";
interface ToolResult { content?: Array<{ type: string; text?: string }>; isError?: boolean; }
interface CallOutcome { ok: boolean; text: string; json: any; }
async function withMcp<T>(
  run: (call: (name: string, args: Record<string, unknown>) => Promise<CallOutcome>, tools: string[]) => Promise<T>
): Promise<T> {
  const server = createServer();
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: "groove-kind-rename", version: "1.0.0" });
  await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);
  const listed = await client.listTools();
  const tools = (listed?.tools ?? []).map((tool) => tool.name);
  const call = async (name: string, args: Record<string, unknown>): Promise<CallOutcome> => {
    try {
      const result = (await client.callTool({ name, arguments: args })) as ToolResult;
      const first = result.content?.[0];
      const text = first && first.type === "text" ? first.text ?? "" : "";
      let json: any;
      try {
        json = JSON.parse(text);
      } catch {
        json = undefined;
      }
      return { ok: !result.isError, text, json };
    } catch (error) {
      return { ok: false, text: (error as Error).message, json: undefined };
    }
  };
  try {
    return await run(call, tools);
  } finally {
    await client.close();
    await server.close();
  }
}
describe("the arrangement track kind is `synth`", () => {
  it("refuses kind:\"instrument\" on add_arrangement_track, naming synth as the value that exists", async () => {
    await withMcp(async (call) => {
      const created = await call("create_arrangement", { blankKind: "synth" });
      expect(created.ok).toBe(true);
      const refused = await call("add_arrangement_track", { arrangementId: created.json.arrangementId, kind: "instrument", name: "钢琴" });
      expect(refused.ok).toBe(false);
      expect(refused.text).toContain("at kind");
      expect(refused.text).toContain('expected one of "synth"|"sampler"|"drumkit"|"fx"|"folder"');
      const listed = await call("get_arrangement", { arrangementId: created.json.arrangementId });
      expect(listed.json.tracks.map((track: { name: string }) => track.name)).not.toContain("钢琴");
    });
  });
  it("refuses kind:\"instrument\" on set_arrangement_track_kind and on create_arrangement too", async () => {
    await withMcp(async (call) => {
      const refusedCreate = await call("create_arrangement", { blankKind: "instrument" });
      expect(refusedCreate.ok).toBe(false);
      expect(refusedCreate.text).toContain("synth");
      const created = await call("create_arrangement", { blankKind: "synth" });
      const trackId = created.json.tracks[0].id;
      const refusedChange = await call("set_arrangement_track_kind", { arrangementId: created.json.arrangementId, trackId, kind: "instrument" });
      expect(refusedChange.ok).toBe(false);
      expect(refusedChange.text).toContain("synth");
      expect(created.json.tracks[0].kind).toBe("synth");
    });
  });
  it("accepts kind:\"synth\" and answers with the built-in preset and the sampler call that would replace it", async () => {
    await withMcp(async (call) => {
      const created = await call("create_arrangement", { blankKind: "synth" });
      const added = await call("add_arrangement_track", { arrangementId: created.json.arrangementId, kind: "synth", name: "钢琴" });
      expect(added.ok).toBe(true);
      const piano = added.json.summary.tracks.find((track: { name: string }) => track.name === "钢琴");
      expect(piano.kind).toBe("synth");
      expect(piano.sound).toMatchObject({ source: "builtin-synth", presetKey: "analogLead", presetName: "Analog Lead", selectable: false });
      const notice = (added.json.problems as string[]).find((problem) => problem.includes("钢琴"));
      expect(notice).toBeDefined();
      expect(notice).toMatch(/kind:"sampler"/);
      expect(notice).toMatch(/add_arrangement_track/);
    });
  });
  it("creates a sampler with its asset in the same call, and refuses the asset on a synth", async () => {
    await withMcp(async (call) => {
      const created = await call("create_arrangement", { blankKind: "drumkit" });
      const sampler = await call("add_arrangement_track", { arrangementId: created.json.arrangementId, kind: "sampler", name: "Piano", assetId: "salamander-grand" });
      expect(sampler.ok).toBe(true);
      expect(sampler.json.summary.tracks.find((track: { name: string }) => track.name === "Piano").sound).toMatchObject({ source: "catalogue-asset", assetId: "salamander-grand", selectable: true });
      const refused = await call("add_arrangement_track", { arrangementId: created.json.arrangementId, kind: "synth", name: "Piano 2", assetId: "salamander-grand" });
      expect(refused.ok).toBe(false);
      expect(refused.text).toMatch(/only a sampler track/);
    });
  });
  it("declares set_arrangement_track_asset, drops set_arrangement_track_instrument, and refuses the old name", async () => {
    await withMcp(async (call, tools) => {
      expect(tools).toContain("set_arrangement_track_asset");
      expect(tools).not.toContain("set_arrangement_track_instrument");
      const old = await call("set_arrangement_track_instrument", { arrangementId: "arrangement-1", trackId: "sampler-1", assetId: "salamander-grand" });
      expect(old.ok).toBe(false);
      expect(old.text).toMatch(/not found/);
    });
  });
});
