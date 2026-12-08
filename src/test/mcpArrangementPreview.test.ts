import { beforeEach, describe, expect, it } from "vitest";
import { TOOLS } from "../../mcp/registry";
import { addMcpTrackNotes, clearMcpArrangements, createMcpArrangement, flattenMcpArrangement, getMcpArrangement, summariseArrangement } from "../../mcp/arrangement";
const preview = TOOLS.find((t) => t.name === "render_arrangement_preview");
const schemaOf = (tool: unknown) =>
  ((tool as { inputSchema: Record<string, { description?: string }> }).inputSchema ?? {}) as Record<
    string,
    { description?: string }
  >;
describe("the arrangement preview tool", () => {
  it("⭐ exists beside render_arrangement and takes a span and a track scope", () => {
    expect(preview, "render_arrangement_preview is gone").toBeDefined();
    const schema = schemaOf(preview);
    for (const key of ["arrangementId", "trackId", "trackIds", "startBar", "endBar", "sampleRate", "channels"])
      expect({ key, present: key in schema }).toEqual({ key, present: true });
  });
  it("⭐ documents the cheap defaults rather than leaving them to be guessed", () => {
    const schema = schemaOf(preview);
    expect(schema.sampleRate?.description ?? "").toContain("8000");
    expect(schema.channels?.description ?? "").toContain("1");
    expect(schema.endBar?.description ?? "").toContain("exclusive");
    expect((preview as unknown as { description: string }).description).toContain("GROOVE_MCP_OUT");
    const described = (preview as unknown as { description: string }).description;
    expect(described).toContain("A/B");
    expect(described.toLowerCase()).toContain("call it twice");
    expect(described).toContain("self-describing");
  });
});
const lanesPlaying = (flattened: { pattern: { tracks: Array<{ steps?: number[] }> } }) =>
  flattened.pattern.tracks.filter((row) => (row.steps ?? []).some((step) => step !== 0)).length;
describe("the preview scope really narrows", () => {
  beforeEach(() => clearMcpArrangements());
  const oneLane = () => {
    const { arrangementId } = createMcpArrangement({ blankKind: "synth" });
    const track = summariseArrangement(arrangementId, getMcpArrangement(arrangementId)!).tracks[0]!;
    addMcpTrackNotes(arrangementId, track.id, [{ pitch: 60, startBeats: 0, lengthBeats: 1, velocity: 100 }]);
    return { arrangementId, trackId: track.id };
  };
  it("plays the lane with no scope, and nothing at all when the scope names no lane", () => {
    const { arrangementId } = oneLane();
    expect(lanesPlaying(flattenMcpArrangement(arrangementId).flattened)).toBeGreaterThan(0);
    expect(lanesPlaying(flattenMcpArrangement(arrangementId, undefined, ["not-a-track"]).flattened)).toBe(0);
    expect(lanesPlaying(flattenMcpArrangement(arrangementId, undefined, [trackIdOf(arrangementId)]).flattened)).toBeGreaterThan(0);
  });
  it("⭐ moves the span to zero and makes the render as long as the span", () => {
    const { arrangementId, trackId } = oneLane();
    addMcpTrackNotes(arrangementId, trackId, [{ pitch: 62, startBeats: 16, lengthBeats: 1, velocity: 100 }, { pitch: 64, startBeats: 16, lengthBeats: 8, velocity: 100 }]);
    const { flattened, bars } = flattenMcpArrangement(arrangementId, { startBar: 4, endBar: 5 });
    expect(bars).toBe(1);
    const rows = flattened.pattern.tracks;
    const firstSounding = Math.min(
      ...rows.flatMap((row) => (row.steps ?? []).map((step, index) => (step !== 0 ? index : Number.POSITIVE_INFINITY)))
    );
    expect(firstSounding).toBe(0);
    expect(flattened.pattern.totalSteps).toBe(16);
  });
  it("⭐ keeps the note out when the span starts after it", () => {
    const { arrangementId } = oneLane();
    expect(lanesPlaying(flattenMcpArrangement(arrangementId, { startBar: 2, endBar: 3 }).flattened)).toBe(0);
    expect(lanesPlaying(flattenMcpArrangement(arrangementId, { startBar: 0, endBar: 1 }).flattened)).toBeGreaterThan(0);
  });
});
function trackIdOf(arrangementId: string): string {
  return summariseArrangement(arrangementId, getMcpArrangement(arrangementId)!).tracks[0]!.id;
}
describe("the render family names where the audio is written", () => {
  it("⭐ every render tool that hands back a file says where it lands", () => {
    for (const name of ["render_arrangement", "render_arrangement_preview", "render_arrangement"]) {
      const tool = TOOLS.find((t) => t.name === name);
      expect({ name, found: tool !== undefined }).toEqual({ name, found: true });
      const described = (tool as unknown as { description: string }).description;
      expect({ name, names: described.includes("GROOVE_MCP_OUT") }).toEqual({ name, names: true });
    }
  });
});
describe("the stems renderer takes a span", () => {
  it("⭐ declares the span, exclusive at its end", () => {
    const schema = schemaOf(TOOLS.find((t) => t.name === "render_arrangement_stems"));
    for (const key of ["startBar", "endBar"])
      expect({ key, present: key in schema }).toEqual({ key, present: true });
    expect(schema.endBar?.description ?? "").toContain("exclusive");
  });
});
