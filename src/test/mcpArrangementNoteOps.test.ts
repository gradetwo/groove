import { beforeEach, describe, expect, it } from "vitest";
import { addMcpTrackNotes, clearMcpArrangements, createMcpArrangement, getMcpArrangement, setMcpTrackNotes } from "../../mcp/arrangement";
import { TOOLS } from "../../mcp/registry";
const tool = (name: string) => {
  const found = TOOLS.find((candidate) => candidate.name === name);
  if (!found) throw new Error(`no tool named ${name}`);
  return found;
};
function seeded(): { arrangementId: string; trackId: string } {
  const summary = createMcpArrangement({ blankKind: "synth" });
  const trackId = summary.tracks[0]!.id;
  addMcpTrackNotes(summary.arrangementId, trackId, [
    { pitch: 36, startBeats: 0, lengthBeats: 0.3, velocity: 100 },
    { pitch: 60, startBeats: 0.5, lengthBeats: 0.9, velocity: 100 },
    { pitch: 63, startBeats: 1, lengthBeats: 0.4, velocity: 100 },
    { pitch: 67, startBeats: 1.5, lengthBeats: 0.6, velocity: 100 },
  ]);
  return { arrangementId: summary.arrangementId, trackId };
}
const notesOf = (arrangementId: string, trackId: string) =>
  getMcpArrangement(arrangementId)?.notesByTrack?.[trackId] ?? [];
describe("the arrangement's note-shaping tools", () => {
  beforeEach(() => {
    clearMcpArrangements();
  });
  it("quantize_arrangement_note_lengths rounds lengths and leaves every start where it was", async () => {
    const { arrangementId, trackId } = seeded();
    const before = notesOf(arrangementId, trackId).map((note) => note.startBeats);
    const result = (await tool("quantize_arrangement_note_lengths").handler({ arrangementId, trackId, snapBeats: 0.25 })) as { status?: string; summary?: unknown; tracks?: Array<{ notes?: number }> };
    expect(result.status).toBe("ok");
    expect(result.summary).toBeUndefined();
    expect(result.tracks?.[0]?.notes).toBe(4);
    const after = notesOf(arrangementId, trackId);
    expect(after.map((note) => note.startBeats)).toEqual(before);
    expect(after.map((note) => note.lengthBeats)).toEqual([0.25, 1, 0.5, 0.5]);
  });
  it("vary_arrangement_notes changes the track through the tool and keeps the lowest note", async () => {
    const { arrangementId, trackId } = seeded();
    const before = notesOf(arrangementId, trackId);
    const result = (await tool("vary_arrangement_notes").handler({ arrangementId, trackId })) as { summary?: unknown; tracks?: Array<{ notes?: number }>; };
    expect(result.summary).toBeUndefined();
    expect(result.tracks?.length).toBe(1);
    const after = notesOf(arrangementId, trackId);
    expect(after.length).toBe(before.length);
    expect(Math.min(...after.map((note) => note.pitch))).toBe(36);
  });
  it("⭐ keeps the full arrangement behind `verbose`, and bounds the delta (finding D1)", () => {
    const { arrangementId, trackId } = seeded();
    const delta = tool("add_arrangement_note").handler({ arrangementId, trackId, pitch: 60, startBeats: 8, lengthBeats: 1, velocity: 100 }) as { status?: string; summary?: unknown; tracks?: Array<{ notes?: number }> };
    expect(delta.status).toBe("ok");
    expect(delta.summary, "the default reply carries no note arrays").toBeUndefined();
    expect(JSON.stringify(delta).length).toBeLessThan(2_000);
    const verbose = tool("add_arrangement_note").handler({ arrangementId, trackId, pitch: 62, startBeats: 9, lengthBeats: 1, velocity: 100, verbose: true }) as { summary?: { tracks?: Array<{ notes?: unknown[] }> } };
    expect(verbose.summary?.tracks?.[0]?.notes?.length).toBeGreaterThan(0);
  });
  it("⭐ refuses notes written to a track that does not exist (finding F04)", () => {
    const { arrangementId } = seeded();
    expect(() =>
      addMcpTrackNotes(arrangementId, "no-such-track", [{ pitch: 60, startBeats: 0, lengthBeats: 1, velocity: 100 }] as never)
    ).toThrow(/no-such-track/);
    expect(() => setMcpTrackNotes(arrangementId, "no-such-track", [{ pitch: 60, startBeats: 0, lengthBeats: 1, velocity: 100 }] as never)).toThrow(/no-such-track/);
  });
});
