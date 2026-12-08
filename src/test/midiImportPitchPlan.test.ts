import { describe, expect, it } from "vitest";
import { createMcpArrangement, getMcpArrangement } from "../../mcp/arrangement";
import { importMcpMidi } from "../../mcp/arrangement";
function midiFile(notes: number[]): string {
  const events: number[] = [];
  for (const pitch of notes) {
    events.push(0x00, 0x90, pitch, 100);
    events.push(0x83, 0x60, 0x80, pitch, 0);
  }
  events.push(0x00, 0xff, 0x2f, 0x00);
  const header = [0x4d, 0x54, 0x68, 0x64, 0, 0, 0, 6, 0, 1, 0, 1, 0x01, 0xe0];
  const track = [0x4d, 0x54, 0x72, 0x6b, (events.length >> 24) & 0xff, (events.length >> 16) & 0xff, (events.length >> 8) & 0xff, events.length & 0xff, ...events];
  return Buffer.from([...header, ...track]).toString("base64");
}
describe("the pitch plan an import reports", () => {
  it("reports the range as numbers and as names, under a stated convention", () => {
    const { arrangementId } = createMcpArrangement({ blankKind: "synth" });
    const result = importMcpMidi(arrangementId, midiFile([60]));
    expect(result.pitchPlan?.notes).toBe(1);
    expect(result.pitchPlan?.range).toEqual({ lowest: 60, highest: 60, lowestName: "C4", highestName: "C4" });
    expect(result.pitchPlan?.convention).toBe("C4");
  });
  it("spans an octave when the file does, so the range is computed rather than assumed", () => {
    const { arrangementId } = createMcpArrangement({ blankKind: "synth" });
    const result = importMcpMidi(arrangementId, midiFile([60, 72, 55]));
    expect(result.pitchPlan?.notes).toBe(3);
    expect(result.pitchPlan?.range).toEqual({ lowest: 55, highest: 72, lowestName: "G3", highestName: "C5" });
  });
  it("states that nothing transposed the notes on the way in", () => {
    const { arrangementId } = createMcpArrangement({ blankKind: "synth" });
    const result = importMcpMidi(arrangementId, midiFile([60, 72]));
    expect(result.pitchPlan?.transposed).toBe(false);
    expect(result.pitchPlan?.transpositions).toEqual([]);
    expect(result.pitchPlan?.methods.join(" ")).toContain("applies no offset");
  });
  it("names the drum-channel question it cannot answer yet, instead of omitting it", () => {
    const { arrangementId } = createMcpArrangement({ blankKind: "synth" });
    const result = importMcpMidi(arrangementId, midiFile([60]));
    const notRead = (result.pitchPlan?.notRead ?? []).join(" ");
    expect(notRead).toContain("channel 10");
    expect(notRead).toContain("channel?: number");
    const trackId = result.trackIds?.[0];
    expect(trackId).toBeTruthy();
  });
  it("lands the file's own numbers in the arrangement, which is the claim that can actually go red", () => {
    const { arrangementId } = createMcpArrangement({ blankKind: "synth" });
    const result = importMcpMidi(arrangementId, midiFile([60, 72]));
    const arrangement = getMcpArrangement(arrangementId);
    const pitches = (result.trackIds ?? [])
      .flatMap((trackId) => arrangement?.notesByTrack?.[trackId] ?? [])
      .map((note) => note.pitch)
      .sort((a, b) => a - b);
    expect(pitches).toEqual([60, 72]);
    expect(result.pitchPlan?.range?.lowest).toBe(60);
    expect(result.pitchPlan?.range?.highest).toBe(72);
  });
});
