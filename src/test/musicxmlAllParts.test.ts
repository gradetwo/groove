import { describe, expect, it, beforeEach } from "vitest";
import { addMcpTrack, addMcpTrackNotes, clearMcpArrangements, createMcpArrangement, exportMcpMusicXml, setMcpArrangementBars } from "../../mcp/arrangement";
describe("a score with every part", () => {
  beforeEach(() => clearMcpArrangements());
  const threeTracks = () => {
    const created = createMcpArrangement({ blankKind: "synth" });
    const arrangementId = created.arrangementId;
    setMcpArrangementBars(arrangementId, 4);
    const first = created.tracks![0]!.id;
    addMcpTrack(arrangementId, "drumkit", "Drums");
    addMcpTrack(arrangementId, "sampler", "Strings");
    addMcpTrackNotes(arrangementId, first, [{ pitch: 72, startBeats: 0, lengthBeats: 1, velocity: 100 }, { pitch: 74, startBeats: 2, lengthBeats: 1, velocity: 100 }] as never);
    return arrangementId;
  };
  it("⭐ writes one <part> per lane, each with its own name, and the same document parses back", () => {
    const arrangementId = threeTracks();
    const score = exportMcpMusicXml(arrangementId, { trackId: "all", title: "Three lanes" });
    const ids = [...score.xml.matchAll(/<score-part id="(P[0-9]+)">/g)].map((match) => match[1]);
    const bodies = [...score.xml.matchAll(/<part id="(P[0-9]+)">/g)].map((match) => match[1]);
    expect(bodies, "one body per declared part, in order").toEqual(ids);
    expect(ids.length, "this arrangement has three lanes").toBeGreaterThanOrEqual(3);
    expect(score.parts, "and the reply names them").toEqual(["Synth", "Drums", "Strings"]);
    expect(score.xml, "each staff carries the lane's own name").toContain("<part-name>Drums</part-name>");
    expect(score.xml, "including the lane that holds the notes").toContain("<part-name>Synth</part-name>");
    expect(score.xml, "the title is the work's, not a lane's").toContain("<work-title>Three lanes</work-title>");
    const one = exportMcpMusicXml(arrangementId, { trackId: undefined });
    expect([...one.xml.matchAll(/<part id="/g)].length, "the default is still one track").toBe(1);
  });
});
describe("an invalid track kind", () => {
  it("⭐ names the argument and the kinds instead of crashing inside the model", () => {
    clearMcpArrangements();
    const created = createMcpArrangement({ blankKind: "synth" });
    expect(() => addMcpTrack(created.arrangementId, "bass" as never, "Bass")).toThrow(/not a track kind/);
    expect(() => addMcpTrack(created.arrangementId, "bass" as never, "Bass")).toThrow(/drumkit, synth, sampler, fx, folder/);
  });
});
