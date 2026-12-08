import { describe, expect, it } from "vitest";
import { compileArrangementToLanes, compileArrangementToSongInput } from "../data/arrangementCompile";
import type { ArrangementV2 } from "../types/arrangementV2";
const arr = (...tracks: ArrangementV2["tracks"]): ArrangementV2 => ({ songId: "s", tracks, sourceSlots: ["A"] });
describe("compiling a v2 arrangement into engine lanes", () => {
  it("turns a sampler track into the audio lane the engine already plays", () => {
    const lanes = compileArrangementToLanes(arr({ id: "t1", kind: "sampler", name: "Drums", sample: { assetId: "virtuosity-drums-basic" } }));
    expect(lanes).toHaveLength(1);
    expect(lanes[0]!.track.track_id).toBe("audio");
    expect(lanes[0]!.track.sample).toEqual({ assetId: "virtuosity-drums-basic" });
    expect(lanes[0]!.sourceTrackId).toBe("t1");
  });
  it("produces no lane at all for a folder, because grouping is not sounding", () => {
    const lanes = compileArrangementToLanes(arr({ id: "f", kind: "folder", name: "Drums" }, { id: "t", kind: "sampler", name: "Kick", sample: { assetId: "x" } }));
    expect(lanes.map((lane) => lane.sourceTrackId)).toEqual(["t"]);
  });
  it("keeps a projected song's original roles instead of collapsing them to one kind", () => {
    const lanes = compileArrangementToLanes(
      arr(
        { id: "kick", kind: "drumkit", name: "Kick", fromTrackId: "kick" },
        { id: "snare", kind: "drumkit", name: "Snare", fromTrackId: "snare" },
        { id: "hihat", kind: "drumkit", name: "Hat", fromTrackId: "hihat" },
        { id: "percussion", kind: "drumkit", name: "Perc", fromTrackId: "percussion" }
      )
    );
    expect(lanes.map((lane) => lane.track.track_id)).toEqual(["kick", "snare", "hihat", "percussion"]);
  });
  it("emits an empty lane for a track with no notes, rather than dropping it", () => {
    const input = compileArrangementToSongInput(arr({ id: "t", kind: "synth", name: "Lead" }));
    expect(input.clips.A.tracks).toHaveLength(1);
    expect(input.clips.A.tracks[0]!.steps.every((step) => step === 0)).toBe(true);
  });
  it("carries a track's own GS-1 sound onto its lane, so the renderer can read it", () => {
    const overrides = { parameters: { FILTER_CUTOFF: 700 }, routes: [{ src: "velocity", dst: "cutoff", amount: 0.5 }] };
    const lanes = compileArrangementToLanes(
      arr(
        { id: "chords", kind: "synth", name: "Chords", fromTrackId: "chords", instrument: "warm_pad", gs1Patch: "gs1.1.xyz", gs1PatchOverrides: overrides },
        { id: "lead", kind: "synth", name: "Lead", fromTrackId: "lead", instrument: "warm_pad" }
      )
    );
    const [chords, lead] = lanes.map((lane) => lane.track);
    expect(chords!.gs1Patch).toBe("gs1.1.xyz");
    expect(chords!.gs1PatchOverrides).toEqual(overrides);
    expect(lead!.gs1Patch).toBeUndefined();
    expect(lead!.gs1PatchOverrides).toBeUndefined();
  });
  it("carries a track's send levels onto its lane, so the renderer can hear them", () => {
    const lanes = compileArrangementToLanes(
      arr(
        { id: "wet", kind: "synth", name: "Wet", fromTrackId: "wet", instrument: "warm_pad", sendA: 0.6, sendB: 0.25 },
        { id: "dry", kind: "synth", name: "Dry", fromTrackId: "dry", instrument: "warm_pad" }
      )
    );
    const [wet, dry] = lanes.map((lane) => lane.track);
    expect(wet!.sendA).toBe(0.6);
    expect(wet!.sendB).toBe(0.25);
    expect(dry!.sendA).toBeUndefined();
    expect(dry!.sendB).toBeUndefined();
  });
});
