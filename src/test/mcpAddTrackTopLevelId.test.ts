import { beforeEach, describe, expect, it } from "vitest";
import { TOOLS } from "../../mcp/registry";
import { addMcpTrackNotes, clearMcpArrangements, createMcpArrangement, getMcpArrangement, summariseArrangement } from "../../mcp/arrangement";
type Handler = (args: Record<string, unknown>, ctx?: unknown) => unknown;
const handlerOf = (name: string): Handler => {
  const tool = TOOLS.find((candidate) => candidate.name === name);
  return (tool as unknown as { handler: Handler }).handler;
};
describe("add_arrangement_track names the new track at the top level", () => {
  beforeEach(() => clearMcpArrangements());
  it("⭐ returns the id, and the nested summary still works", () => {
    const { arrangementId } = createMcpArrangement({ blankKind: "synth" });
    const reply = handlerOf("add_arrangement_track")({ arrangementId, kind: "synth" }) as { trackId?: string; summary?: { tracks: Array<{ id: string }> }; };
    const nested = reply.summary?.tracks?.[(reply.summary?.tracks?.length ?? 0) - 1]?.id;
    expect({ topLevel: typeof reply.trackId === "string", matchesNested: reply.trackId === nested }) .toEqual({ topLevel: true, matchesNested: true });
  });
  it("⭐ the returned id is the one the next call needs", () => {
    const { arrangementId } = createMcpArrangement({ blankKind: "synth" });
    const reply = handlerOf("add_arrangement_track")({ arrangementId, kind: "synth" }) as { trackId: string };
    addMcpTrackNotes(arrangementId, reply.trackId, [{ pitch: 60, startBeats: 0, lengthBeats: 1, velocity: 100 }]);
    const track = summariseArrangement(arrangementId, getMcpArrangement(arrangementId)!).tracks.find((t) => t.id === reply.trackId);
    expect(track, "the id from the reply is not a track in the arrangement").toBeDefined();
  });
  it("⭐ still measures, so a renamed tool cannot pass quietly", () => {
    const names = TOOLS.map((tool) => tool.name);
    expect({ has: names.includes("add_arrangement_track"), tools: names.length > 70 }).toEqual({ has: true, tools: true });
  });
});
