import { beforeEach, describe, expect, it } from "vitest";
import {
  addMcpTake,
  addMcpTrack,
  addMcpTrackNotes,
  assignMcpTakeRange,
  clearMcpArrangements,
  createMcpArrangement,
  describeMcpArrangement,
  flattenMcpArrangement,
  getMcpArrangement,
  importMcpMusicXml,
  importMcpMusicXmlBytes,
  removeMcpTrack,
  renameMcpTrack,
  selectMcpTake,
  setMcpTrackCollapsed,
  setMcpTrackFlag,
  setMcpTrackAsset,
  setMcpTrackKind,
  setMcpTrackParent,
  setMcpTrackRegion,
  setMcpTrackSteps,
  summariseArrangement,
} from "../../mcp/arrangement";
import { createArrangement, resetTrackIdsForTests } from "../data/arrangementEdits";
import { compileArrangementToLanes } from "../data/arrangementCompile";
import { resolveInstrumentPresetKey } from "../audio/instrumentPresets";
import type { ArrangementV2 } from "../types/arrangementV2";
import { buildMxlZip, toBase64 } from "./fixtures/mxlZip";
beforeEach(() => {
  clearMcpArrangements();
  resetTrackIdsForTests();
});
const withoutSynthNotice = (problems: readonly string[]): string[] =>
  problems.filter((problem) => !problem.includes("is a synth track and sounds through the built-in preset"));
const template = () => createMcpArrangement({ templateId: "samplers", songId: "s" });
describe("creating an arrangement", () => {
  it("uses a template, and reports the templates it would accept", () => {
    const summary = template();
    expect(summary.trackCount).toBeGreaterThan(0);
    expect(summary.tracks.every((track) => track.kind === "sampler")).toBe(true);
    expect(summary.templates).toContain("drums-bass");
  });
  it("refuses a template that does not exist, naming the ones that do", () => {
    expect(() => createMcpArrangement({ templateId: "not-a-template" })).toThrow(/the templates are/);
  });
  it("hands an MCP caller no notes it did not write, whichever way the arrangement was made", () => {
    const blank = createMcpArrangement({ blankKind: "sampler" });
    const fromTemplate = template();
    const added = addMcpTrack(blank.arrangementId, "drumkit");
    for (const summary of [blank, fromTemplate, added.summary]) {
      for (const track of summary.tracks) expect(track.notes).toEqual([]);
    }
    expect(blank.tracks[0]!.sampleAssetId).toBe("virtuosity-drums-basic");
  });
  it("names starter content instead of leaving the caller to find it by ear", () => {
    const seeded = createArrangement("probe", "sampler");
    const trackId = seeded.tracks[0]!.id;
    const notes = seeded.notesByTrack![trackId]!;
    expect(notes.length).toBeGreaterThan(0);
    expect(summariseArrangement("probe", seeded).problems.some((problem) => /starter note\(s\)/.test(problem))).toBe(true);
    const edited = { ...seeded, notesByTrack: { ...seeded.notesByTrack, [trackId]: [...notes, { pitch: 67, startBeats: 4, lengthBeats: 0.25, velocity: 100 }] } };
    expect(summariseArrangement("probe", edited).problems.some((problem) => /starter note\(s\)/.test(problem))).toBe(false);
  });
  it("does not report a chord as lost, because a stack column now reaches the lane", () => {
    const { arrangementId } = createMcpArrangement({ blankKind: "synth" });
    const track = summariseArrangement(arrangementId, getMcpArrangement(arrangementId)!).tracks[0]!;
    addMcpTrackNotes(arrangementId, track.id, [
      { pitch: 60, startBeats: 0, lengthBeats: 1, velocity: 100 },
      { pitch: 64, startBeats: 0, lengthBeats: 1, velocity: 100 },
      { pitch: 67, startBeats: 0, lengthBeats: 1, velocity: 100 },
    ]);
    const chord = summariseArrangement(arrangementId, getMcpArrangement(arrangementId)!).problems.find((problem) =>
      /step 0/.test(problem)
    );
    expect(chord).toBeUndefined();
    expect(summariseArrangement(arrangementId, getMcpArrangement(arrangementId)!).tracks[0]!.notes).toHaveLength(3);
    const single = createMcpArrangement({ blankKind: "synth" });
    const singleTrack = summariseArrangement(single.arrangementId, getMcpArrangement(single.arrangementId)!).tracks[0]!;
    addMcpTrackNotes(single.arrangementId, singleTrack.id, [{ pitch: 60, startBeats: 0, lengthBeats: 1, velocity: 100 }]);
    expect(
      summariseArrangement(single.arrangementId, getMcpArrangement(single.arrangementId)!).problems.some((problem) =>
        /keeps one pitch/.test(problem)
      )
    ).toBe(false);
  });
  it("reports a sampler track's instrument, which the template already gives it", () => {
    const summary = template();
    expect(summary.tracks.every((track) => track.sampleAssetId !== undefined)).toBe(true);
    expect(summary.problems).toEqual([]);
  });
  it("gives a track that becomes a sampler the default instrument, so no path leads to a silent one", () => {
    const { arrangementId } = createMcpArrangement({ blankKind: "synth" });
    const track = summariseArrangement(arrangementId, getMcpArrangement(arrangementId)!).tracks[0]!;
    const asSampler = setMcpTrackKind(arrangementId, track.id, "sampler");
    expect(asSampler.summary.tracks[0]!.sampleAssetId).toBe("virtuosity-drums-basic");
    expect(asSampler.problems).toEqual([]);
  });
  it("keeps each arrangement under its own id, because calls are stateless", () => {
    const first = createMcpArrangement({ templateId: "drums-bass" });
    const second = createMcpArrangement({ templateId: "samplers" });
    expect(first.arrangementId).not.toBe(second.arrangementId);
    expect(getMcpArrangement(second.arrangementId)).toBeDefined();
    expect(summariseArrangement(first.arrangementId, getMcpArrangement(first.arrangementId)!).tracks).toHaveLength(first.trackCount);
  });
});
describe("editing an arrangement", () => {
  it("adds and removes a track through the same code the interface calls", () => {
    const { arrangementId } = createMcpArrangement({ blankKind: "drumkit" });
    const added = addMcpTrack(arrangementId, "synth", "Bass");
    expect(withoutSynthNotice(added.problems)).toEqual([]);
    const bass = added.summary.tracks.find((track) => track.name === "Bass")!;
    expect(bass.kind).toBe("synth");
    const removed = removeMcpTrack(arrangementId, bass.id);
    expect(removed.summary.tracks.some((track) => track.id === bass.id)).toBe(false);
  });
  it("points a sampler track at an instrument and reports it back", () => {
    const { arrangementId } = createMcpArrangement({ blankKind: "sampler" });
    const track = summariseArrangement(arrangementId, getMcpArrangement(arrangementId)!).tracks[0]!;
    const result = setMcpTrackAsset(arrangementId, track.id, "salamander-grand");
    expect(result.summary.tracks[0]!.sampleAssetId).toBe("salamander-grand");
    expect(result.problems).toEqual([]);
  });
  it("refuses an instrument on a track whose kind does not play one, rather than doing nothing", () => {
    const { arrangementId } = createMcpArrangement({ blankKind: "drumkit" });
    const track = summariseArrangement(arrangementId, getMcpArrangement(arrangementId)!).tracks[0]!;
    expect(() => setMcpTrackAsset(arrangementId, track.id, "salamander-grand")).toThrow(/only a sampler track/);
  });
  it("writes a whole step pattern and reads back how many are on", () => {
    const { arrangementId } = createMcpArrangement({ blankKind: "drumkit" });
    const track = summariseArrangement(arrangementId, getMcpArrangement(arrangementId)!).tracks[0]!;
    const written = setMcpTrackSteps(arrangementId, track.id, [1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0]);
    expect(written.summary.tracks[0]!.stepsOn).toBe(4);
    expect(written.summary.tracks[0]!.steps).toHaveLength(16);
  });
  it("sets a kind, a name, a flag and a folder", () => {
    const { arrangementId } = createMcpArrangement({ blankKind: "synth" });
    const first = summariseArrangement(arrangementId, getMcpArrangement(arrangementId)!).tracks[0]!;
    const asSampler = setMcpTrackKind(arrangementId, first.id, "sampler");
    expect(asSampler.summary.tracks[0]!.kind).toBe("sampler");
    expect(renameMcpTrack(arrangementId, first.id, "Piano").summary.tracks[0]!.name).toBe("Piano");
    expect(setMcpTrackFlag(arrangementId, first.id, "muted", true).summary.tracks[0]!.muted).toBe(true);
    const folder = addMcpTrack(arrangementId, "folder", "Group").summary.tracks.find((track) => track.kind === "folder")!;
    const nested = setMcpTrackParent(arrangementId, first.id, folder.id);
    expect(nested.summary.tracks.find((track) => track.id === first.id)!.parentId).toBe(folder.id);
    expect(setMcpTrackParent(arrangementId, first.id, null).summary.tracks.find((track) => track.id === first.id)!.parentId).toBeUndefined();
  });
  it("refuses a track id that is not there, naming the ones that are", () => {
    const { arrangementId } = createMcpArrangement({ blankKind: "synth" });
    expect(() => renameMcpTrack(arrangementId, "track-nope", "x")).toThrow(/its tracks are/);
    expect(() => removeMcpTrack(arrangementId, "track-nope")).toThrow(/no track/);
  });
  it("⭐ places a track's region where the interface's drag would, and reads it back", () => {
    const { arrangementId } = createMcpArrangement({ blankKind: "synth" });
    const first = summariseArrangement(arrangementId, getMcpArrangement(arrangementId)!).tracks[0]!;
    expect(getMcpArrangement(arrangementId)!.tracks[0]!.region).toBeUndefined();
    setMcpTrackRegion(arrangementId, first.id, 2, 5);
    expect(getMcpArrangement(arrangementId)!.tracks[0]!.region).toEqual({ startBar: 2, endBar: 5 });
    setMcpTrackRegion(arrangementId, first.id, 2, 2);
    expect(getMcpArrangement(arrangementId)!.tracks[0]!.region).toEqual({ startBar: 2, endBar: 3 });
    setMcpTrackRegion(arrangementId, first.id, null, null);
    expect(getMcpArrangement(arrangementId)!.tracks[0]!.region).toBeUndefined();
  });
  it("refuses half a range, and a track that is not there — an assumption must not look like a reading", () => {
    const { arrangementId } = createMcpArrangement({ blankKind: "synth" });
    const first = summariseArrangement(arrangementId, getMcpArrangement(arrangementId)!).tracks[0]!;
    expect(() => setMcpTrackRegion(arrangementId, first.id, 2, null)).toThrow(/both startBar and endBar/);
    expect(() => setMcpTrackRegion(arrangementId, "track-nope", 1, 2)).toThrow(/its tracks are/);
  });
  it("refuses an unknown arrangement id with the tool that creates one", () => {
    expect(() => addMcpTrack("arrangement-nope", "synth")).toThrow(/create_arrangement/);
  });
});
describe("recording onto a track", () => {
  it("files a take and selects it, so it is the one heard", () => {
    const { arrangementId } = createMcpArrangement({ blankKind: "sampler" });
    const track = summariseArrangement(arrangementId, getMcpArrangement(arrangementId)!).tracks[0]!;
    const filed = addMcpTake(arrangementId, { trackId: track.id, source: "audio", label: "take one", recordedAt: 10 });
    expect(filed.summary.tracks[0]!.takes).toEqual(["take-1"]);
    expect(filed.summary.tracks[0]!.selectedTakeId).toBe("take-1");
  });
  it("claims the bar range when the capture covered one", () => {
    const { arrangementId } = createMcpArrangement({ blankKind: "synth" });
    const track = summariseArrangement(arrangementId, getMcpArrangement(arrangementId)!).tracks[0]!;
    addMcpTake(arrangementId, { trackId: track.id, source: "midi", startBar: 2, endBar: 4, recordedAt: 1 });
    const regions = getMcpArrangement(arrangementId)!.tracks[0]!.takeRegions;
    expect(regions).toEqual([{ startBar: 2, endBar: 4, takeId: "take-1" }]);
  });
  it("refuses a take id that is not on the track", () => {
    const { arrangementId } = createMcpArrangement({ blankKind: "synth" });
    const track = summariseArrangement(arrangementId, getMcpArrangement(arrangementId)!).tracks[0]!;
    expect(() => selectMcpTake(arrangementId, track.id, "take-9")).toThrow(/has no take/);
    expect(selectMcpTake(arrangementId, track.id, null).summary.tracks[0]!.selectedTakeId).toBeUndefined();
  });
  it("reads one line per track, so a caller can log what it built", () => {
    const { arrangementId } = createMcpArrangement({ blankKind: "sampler" });
    const track = summariseArrangement(arrangementId, getMcpArrangement(arrangementId)!).tracks[0]!;
    setMcpTrackAsset(arrangementId, track.id, "salamander-grand");
    addMcpTake(arrangementId, { trackId: track.id, source: "audio", recordedAt: 4 });
    const line = describeMcpArrangement(arrangementId);
    expect(line).toContain("salamander-grand");
    expect(line).toContain("1 take(s)");
    expect(line).toContain("steps");
  });
  it("claims an existing take for a bar range, splitting one it crosses", () => {
    const { arrangementId } = createMcpArrangement({ blankKind: "synth" });
    const track = summariseArrangement(arrangementId, getMcpArrangement(arrangementId)!).tracks[0]!;
    addMcpTake(arrangementId, { trackId: track.id, source: "midi", recordedAt: 1 });
    addMcpTake(arrangementId, { trackId: track.id, source: "midi", recordedAt: 2 });
    const claimed = assignMcpTakeRange(arrangementId, track.id, "take-1", 0, 4);
    expect(withoutSynthNotice(claimed.summary.problems)).toEqual([]);
    expect(getMcpArrangement(arrangementId)!.tracks[0]!.takeRegions).toEqual([{ startBar: 0, endBar: 4, takeId: "take-1" }]);
    assignMcpTakeRange(arrangementId, track.id, "take-2", 2, 6);
    expect(getMcpArrangement(arrangementId)!.tracks[0]!.takeRegions).toEqual([{ startBar: 0, endBar: 2, takeId: "take-1" }, { startBar: 2, endBar: 6, takeId: "take-2" }]);
  });
  it("refuses a range that ends where it starts, and a take that is not there", () => {
    const { arrangementId } = createMcpArrangement({ blankKind: "synth" });
    const track = summariseArrangement(arrangementId, getMcpArrangement(arrangementId)!).tracks[0]!;
    addMcpTake(arrangementId, { trackId: track.id, source: "midi", recordedAt: 1 });
    expect(() => assignMcpTakeRange(arrangementId, track.id, "take-1", 4, 4)).toThrow(/must end after it starts/);
    expect(() => assignMcpTakeRange(arrangementId, track.id, "take-9", 0, 4)).toThrow(/has no take/);
  });
  it("folds a track without changing what it plays", () => {
    const { arrangementId } = createMcpArrangement({ blankKind: "drumkit" });
    const before = summariseArrangement(arrangementId, getMcpArrangement(arrangementId)!).tracks[0]!;
    const folded = setMcpTrackCollapsed(arrangementId, before.id, true);
    expect(folded.summary.tracks[0]!.collapsed).toBe(true);
    expect(folded.summary.tracks[0]!.steps).toEqual(before.steps);
  });
  it("flattens to something the renderer can bounce, through the application's own chain", () => {
    const { arrangementId } = createMcpArrangement({ blankKind: "drumkit" });
    const track = summariseArrangement(arrangementId, getMcpArrangement(arrangementId)!).tracks[0]!;
    addMcpTrackNotes(arrangementId, track.id, [{ pitch: 36, startBeats: 0, lengthBeats: 0.25, velocity: 100 }]);
    const { flattened, bars } = flattenMcpArrangement(arrangementId);
    expect(bars).toBeGreaterThan(0);
    expect(flattened.pattern.tracks.length).toBeGreaterThan(0);
    expect(flattened.totalSteps).toBeGreaterThan(0);
    expect(flattened.pattern.tracks.some((row) => (row.steps ?? []).some((step) => step !== 0))).toBe(true);
  });
  it("refuses to render an arrangement with no tracks, and says which arrangement to make", () => {
    const { arrangementId } = createMcpArrangement({ blankKind: "drumkit" });
    const track = summariseArrangement(arrangementId, getMcpArrangement(arrangementId)!).tracks[0]!;
    removeMcpTrack(arrangementId, track.id);
    expect(() => flattenMcpArrangement(arrangementId)).toThrow(/no tracks/);
    expect(() => flattenMcpArrangement("arrangement-nope")).toThrow(/create_arrangement/);
  });
});
describe("importing a score onto the arrangement", () => {
  const twoPartXml = `<?xml version="1.0"?><score-partwise version="4.0">
    <part-list>
      <score-part id="P1"><part-name>Right Hand</part-name></score-part>
      <score-part id="P2"><part-name>Left Hand</part-name></score-part>
    </part-list>
    <part id="P1"><measure number="1">
      <attributes><divisions>1</divisions><time><beats>4</beats><beat-type>4</beat-type></time></attributes>
      <note><pitch><step>C</step><octave>5</octave></pitch><duration>2</duration></note>
      <note><pitch><step>D</step><octave>5</octave></pitch><duration>2</duration></note>
    </measure></part>
    <part id="P2"><measure number="1">
      <attributes><divisions>1</divisions><time><beats>4</beats><beat-type>4</beat-type></time></attributes>
      <note><pitch><step>C</step><octave>3</octave></pitch><duration>4</duration></note>
    </measure></part>
  </score-partwise>`;
  it("adds the first part by default, named after the part", () => {
    const { arrangementId } = createMcpArrangement({ blankKind: "synth" });
    const result = importMcpMusicXml(arrangementId, twoPartXml);
    expect(result.trackIds).toHaveLength(1);
    const track = result.summary.tracks.find((candidate) => candidate.id === result.trackIds![0])!;
    expect(track.name).toBe("Right Hand");
    expect(track.notes.map((entry) => entry.pitch)).toEqual([72, 74]);
    expect(result.notes).toBe(2);
    expect(result.problems).toEqual([]);
  });
  it('adds every part as its own track when partIndex is "all"', () => {
    const { arrangementId } = createMcpArrangement({ blankKind: "synth" });
    const result = importMcpMusicXml(arrangementId, twoPartXml, { partIndex: "all" });
    expect(result.trackIds).toHaveLength(2);
    const [right, left] = result.trackIds!.map((id) => result.summary.tracks.find((candidate) => candidate.id === id)!);
    expect(right!.name).toBe("Right Hand");
    expect(left!.name).toBe("Left Hand");
    expect(right!.notes.map((entry) => entry.pitch)).toEqual([72, 74]);
    expect(left!.notes.map((entry) => entry.pitch)).toEqual([48]);
    expect(result.notes).toBe(3);
    expect(result.problems).toEqual([]);
  });
  it("reads a compressed .mxl from its bytes, and says that is what it read", async () => {
    const { arrangementId } = createMcpArrangement({ blankKind: "synth" });
    const result = await importMcpMusicXmlBytes(arrangementId, toBase64(buildMxlZip([["score.musicxml", twoPartXml]])), { partIndex: "all" });
    expect(result.format).toBe("mxl");
    expect(result.summary.tracks.map((track) => track.name)).toContain("Left Hand");
    expect(result.notes).toBe(3);
    expect(result.trackIds).toHaveLength(2);
  });
  it("refuses a part index that is not in the file, naming how many there are", () => {
    const { arrangementId } = createMcpArrangement({ blankKind: "synth" });
    expect(() => importMcpMusicXml(arrangementId, twoPartXml, { partIndex: 7 })).toThrow(/2 part\(s\), so there is no part 7/);
  });
  it("leaves an empty part out and says so, rather than adding a track that holds nothing", () => {
    const xml = `<?xml version="1.0"?><score-partwise version="4.0">
      <part-list><score-part id="P1"><part-name>Silent</part-name></score-part></part-list>
      <part id="P1"><measure number="1"><attributes><divisions>1</divisions></attributes><note><rest/><duration>4</duration></note></measure></part>
    </score-partwise>`;
    const { arrangementId } = createMcpArrangement({ blankKind: "synth" });
    const result = importMcpMusicXml(arrangementId, xml, { partIndex: "all" });
    expect(result.trackIds).toEqual([]);
    expect(result.problems.join(" ")).toMatch(/"Silent" holds no notes/);
  });
});
describe("what a track actually sounds through", () => {
  it("names the built-in preset on the track, read from the same resolution the renderer performs", () => {
    const { arrangementId } = createMcpArrangement({ blankKind: "synth" });
    const added = addMcpTrack(arrangementId, "synth", "钢琴");
    const piano = added.summary.tracks.find((entry) => entry.name === "钢琴")!;
    expect(piano.kind).toBe("synth");
    expect(piano.sound.source).toBe("builtin-synth");
    expect(piano.sound.presetKey).toBe("analogLead");
    expect(piano.sound.presetName).toBe("Analog Lead");
    expect(piano.sound.selectable).toBe(false);
    expect(piano.sound.guidance).toMatch(/kind:"sampler"/);
    const lane = compileArrangementToLanes(getMcpArrangement(arrangementId)!).find((entry) => entry.sourceTrackId === piano.id)!;
    expect(piano.sound.presetKey).toBe(resolveInstrumentPresetKey(lane.track.instrument, lane.track.track_id));
    expect(lane.track.track_id).toBe("lead");
    expect(lane.track.instrument).toBe("synth");
  });
  it("puts the explanation and the next step in problems, not a bare 'no instrument'", () => {
    const { arrangementId } = createMcpArrangement({ blankKind: "synth" });
    const added = addMcpTrack(arrangementId, "synth", "钢琴");
    const notice = added.problems.find((problem) => problem.includes("钢琴"));
    expect(notice).toBeDefined();
    expect(notice).toMatch(/built-in preset "Analog Lead" \(analogLead\)/);
    expect(notice).toMatch(/kind:"sampler"/);
    expect(notice).toMatch(/add_arrangement_track/);
    expect(notice).toMatch(/list_arrangement_instruments/);
    const reread = summariseArrangement(arrangementId, getMcpArrangement(arrangementId)!);
    expect(reread.problems.some((problem) => problem.includes("Analog Lead"))).toBe(true);
  });
  it("writes the source on describe_arrangement's own line, so a log says what will be heard", () => {
    const { arrangementId } = createMcpArrangement({ blankKind: "synth" });
    const line = describeMcpArrangement(arrangementId);
    expect(line).toContain('built-in synth preset "Analog Lead" (analogLead)');
  });
  it("takes an assetId in the same call that creates a sampler track — one step, not two", () => {
    const { arrangementId } = createMcpArrangement({ blankKind: "drumkit" });
    const created = addMcpTrack(arrangementId, "sampler", "Piano", "salamander-grand");
    const piano = created.summary.tracks.find((entry) => entry.name === "Piano")!;
    expect(piano.sampleAssetId).toBe("salamander-grand");
    expect(piano.sound).toMatchObject({ source: "catalogue-asset", assetId: "salamander-grand", selectable: true });
    const reread = summariseArrangement(arrangementId, getMcpArrangement(arrangementId)!);
    expect(reread.tracks.find((entry) => entry.id === piano.id)!.sampleAssetId).toBe("salamander-grand");
    expect(reread.problems).toEqual([]);
  });
  it("refuses an assetId on a synth track rather than ignoring it, and adds nothing", () => {
    const { arrangementId } = createMcpArrangement({ blankKind: "synth" });
    expect(() => addMcpTrack(arrangementId, "synth", "Piano", "salamander-grand")).toThrow(/only a sampler track/);
    expect(getMcpArrangement(arrangementId)!.tracks).toHaveLength(1);
  });
  it("refuses a track kind this build does not have, naming it, rather than compiling it as nothing", () => {
    const legacy = { ...createArrangement("s", "synth"), tracks: [{ id: "t1", kind: "instrument", name: "钢琴" }] } as unknown as ArrangementV2;
    expect(() => compileArrangementToLanes(legacy)).toThrow(/kind "instrument"/);
    expect(() => compileArrangementToLanes(legacy)).toThrow(/synth/);
  });
});
