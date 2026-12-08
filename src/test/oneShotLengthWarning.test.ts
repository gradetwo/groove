import { describe, expect, it, beforeEach } from "vitest";
import { addMcpTrackNotes, clearMcpArrangements, createMcpArrangement, setMcpArrangementBars, setMcpTrackAsset } from "../../mcp/arrangement";
import { playableTechniques } from "../../src/data/stringTechniques";
describe("a one-shot's length limit", () => {
  beforeEach(() => clearMcpArrangements());
  const pizzicato = playableTechniques().find((program) => /Pizz/.test(program.assetId) && program.maxSampleSeconds < 6)!;
  it("⭐ names the limit when a written note outlasts the recording, and stays quiet when it does not", () => {
    const created = createMcpArrangement({ blankKind: "sampler" });
    const trackId = created.tracks![0]!.id;
    setMcpArrangementBars(created.arrangementId, 16);
    setMcpTrackAsset(created.arrangementId, trackId, pizzicato.assetId);
    const tooLong = addMcpTrackNotes(created.arrangementId, trackId, [{ pitch: 48, startBeats: 0, lengthBeats: 30, velocity: 100 }] as never);
    const complaint = tooLong.problems.find((problem) => problem.includes(pizzicato.assetId));
    expect(complaint, `the reply must name ${pizzicato.assetId}'s limit: ${JSON.stringify(tooLong.problems)}`).toBeTruthy();
    expect(complaint).toMatch(/stops before the note does/);
    expect(complaint, "and give the numbers, so the caller can shorten it precisely").toMatch(new RegExp(`${pizzicato.maxSampleSeconds}s`));
    const fine = addMcpTrackNotes(created.arrangementId, trackId, [{ pitch: 48, startBeats: 32, lengthBeats: 0.5, velocity: 100 }] as never);
    expect(fine.problems.some((problem) => problem.includes(pizzicato.assetId))).toBe(false);
  });
  it("⭐ names the risky band between the shortest and the longest sample, and stays quiet below it", () => {
    const created = createMcpArrangement({ blankKind: "sampler" });
    const trackId = created.tracks![0]!.id;
    setMcpArrangementBars(created.arrangementId, 16);
    setMcpTrackAsset(created.arrangementId, trackId, pizzicato.assetId);
    const risky = addMcpTrackNotes(created.arrangementId, trackId, [{ pitch: 48, startBeats: 0, lengthBeats: pizzicato.safeSeconds + pizzicato.maxSampleSeconds, velocity: 100 }] as never);
    const sentence = risky.problems.find((problem) => problem.includes(pizzicato.assetId));
    expect(sentence, `a note inside the band must be named: ${JSON.stringify(risky.problems)}`).toBeTruthy();
    expect(sentence).toMatch(/depends on which pitch's sample answers it/);
    expect(sentence, "and it must carry the safe number, which is the actionable one").toMatch(new RegExp(`${pizzicato.safeSeconds}s`));
    const short = addMcpTrackNotes(created.arrangementId, trackId, [{ pitch: 48, startBeats: 40, lengthBeats: pizzicato.safeSeconds, velocity: 100 }] as never);
    expect(short.problems.some((problem) => problem.includes(pizzicato.assetId))).toBe(false);
  });
});
