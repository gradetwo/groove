import { describe, expect, it } from "vitest";
import { compileArrangementToLanes } from "../data/arrangementCompile";
import { valueAt } from "../data/automation";
import { STEP_BEATS } from "../data/noteEvents";
import { DEFAULT_TRACK_VOLUME, deriveTrackStates } from "../audio/trackStates";
import type { ArrangementV2, TrackV2 } from "../types/arrangementV2";
function arrangementWith(track: Partial<TrackV2>): ArrangementV2 {
  return { songId: "song", sourceSlots: [], bars: 1, tracks: [{ id: "t1", kind: "synth", name: "Keys", ...track }] };
}
describe("an arrangement track's level and position on its compiled lane", () => {
  it("writes neither key when the track states neither, so the engine's default stands exactly as before", () => {
    const lane = compileArrangementToLanes(arrangementWith({}))[0]!.track;
    expect("volume" in lane).toBe(false);
    expect("pan" in lane).toBe(false);
    expect(deriveTrackStates({ tracks: [lane] })[0]!.volume).toBe(DEFAULT_TRACK_VOLUME);
    expect(deriveTrackStates({ tracks: [lane] })[0]!.pan).toBe(0);
  });
  it("takes `gainDb: 0` as unity, which is 1.94 dB above the no-opinion default — deliberately", () => {
    const lane = compileArrangementToLanes(arrangementWith({ gainDb: 0 }))[0]!.track;
    expect(lane.volume).toBe(1);
    expect(20 * Math.log10(1 / DEFAULT_TRACK_VOLUME)).toBeCloseTo(1.938, 3);
  });
  it("maps dB to a linear fader, and clamps at the mixer's own +6 dB ceiling", () => {
    expect(compileArrangementToLanes(arrangementWith({ gainDb: -6.0206 }))[0]!.track.volume).toBeCloseTo(0.5, 4);
    expect(compileArrangementToLanes(arrangementWith({ gainDb: -60 }))[0]!.track.volume).toBeCloseTo(0.001, 5);
    expect(compileArrangementToLanes(arrangementWith({ gainDb: 12 }))[0]!.track.volume).toBe(2);
  });
  it("carries pan in the model's own −1…1 range, clamped", () => {
    expect(compileArrangementToLanes(arrangementWith({ pan: -1 }))[0]!.track.pan).toBe(-1);
    expect(compileArrangementToLanes(arrangementWith({ pan: 0.5 }))[0]!.track.pan).toBe(0.5);
    expect(compileArrangementToLanes(arrangementWith({ pan: 3 }))[0]!.track.pan).toBe(1);
  });
});
describe("an automated level on its compiled lane", () => {
  const fade = { parameter: "gainDb" as const, points: [{ atBeats: 0, value: 0 }, { atBeats: 4, value: -6.0206 }] };
  it("⭐ expands the curve to one linear fader per step, and the static level still describes the lane", () => {
    const lane = compileArrangementToLanes(arrangementWith({ gainDb: 0, automation: [fade] }))[0]!.track;
    const perStep = lane.volumeByStep;
    expect(perStep, "an automated lane carries the curve").toBeDefined();
    expect(perStep!.length, "one value per step of the compiled lane").toBe(lane.steps.length);
    expect(perStep![0], "the curve starts at unity").toBeCloseTo(1, 6);
    for (const step of [0, 4, 8, 15]) {
      const beats = step * STEP_BEATS;
      const expected = Math.min(2, Math.max(0, Math.pow(10, valueAt(fade.points, beats) / 20)));
      expect(perStep![step], `step ${step} at beat ${beats}`).toBeCloseTo(expected, 6);
    }
    expect(perStep![4]).toBeLessThan(perStep![0]);
    expect(lane.volume, "the mixer's own fader still describes the lane").toBe(1);
  });
  it("⭐ writes no curve at all when the track is not automated, so old projects compile unchanged", () => {
    const plain = compileArrangementToLanes(arrangementWith({ gainDb: -6 }))[0]!.track;
    expect("volumeByStep" in plain).toBe(false);
    const empty = compileArrangementToLanes(arrangementWith({ automation: [{ parameter: "gainDb", points: [] }] }))[0]!.track;
    expect("volumeByStep" in empty).toBe(false);
  });
  it("⭐ honours the mixer's ceiling rather than letting a curve exceed what it can play", () => {
    const loud = compileArrangementToLanes(arrangementWith({ automation: [{ parameter: "gainDb", points: [{ atBeats: 0, value: 99 }] }] }))[0]!.track;
    expect(loud.volumeByStep![0]).toBeLessThanOrEqual(2);
  });
});
describe("an automated pan or send on its compiled lane", () => {
  it("⭐ emits a per-step curve for pan, send A and send B, each under its own key", () => {
    const lane = compileArrangementToLanes(
      arrangementWith({
        pan: 0,
        sendA: 0,
        sendB: 0,
        automation: [
          { parameter: "pan", points: [{ atBeats: 0, value: -1 }, { atBeats: 4, value: 1 }] },
          { parameter: "sendA", points: [{ atBeats: 0, value: 0 }, { atBeats: 4, value: 1 }] },
          { parameter: "sendB", points: [{ atBeats: 0, value: 0.5 }] },
        ],
      })
    )[0]!.track;
    expect(lane.panByStep, "pan has its own key").toBeDefined();
    expect(lane.sendAByStep).toBeDefined();
    expect(lane.sendBByStep, "a single point is still a curve").toBeDefined();
    expect(lane.volumeByStep, "and a level that is not automated emits nothing").toBeUndefined();
    expect(lane.panByStep![0]).toBeCloseTo(-1, 6);
    expect(lane.sendAByStep![0]).toBeCloseTo(0, 6);
    expect(lane.pan).toBe(0);
  });
  it("⭐ keeps a level lane working unchanged, so the widening changed nothing for it", () => {
    const lane = compileArrangementToLanes(arrangementWith({ gainDb: 0, automation: [{ parameter: "gainDb", points: [{ atBeats: 0, value: 0 }, { atBeats: 4, value: -6.0206 }] }] }))[0]!.track;
    expect(lane.volumeByStep![0]).toBeCloseTo(1, 6);
    expect(lane.panByStep).toBeUndefined();
  });
});
describe("an automated EQ band field", () => {
  it("⭐ emits a per-step curve keyed by the lane's own name", () => {
    const lane = compileArrangementToLanes(
      arrangementWith({ automation: [{ parameter: "low.gainDb", points: [{ atBeats: 0, value: -6 }, { atBeats: 4, value: 6 }] }, { parameter: "mid.hz", points: [{ atBeats: 0, value: 400 }] }] })
    )[0]!.track;
    expect(lane.insertByStep, "the insert lanes travel as one map").toBeDefined();
    expect(Object.keys(lane.insertByStep!).sort()).toEqual(["low.gainDb", "mid.hz"]);
    expect(lane.insertByStep!["low.gainDb"]![0]).toBeCloseTo(-6, 6);
    expect(lane.insertByStep!["mid.hz"]![0]).toBeCloseTo(400, 6);
    expect(lane.volumeByStep).toBeUndefined();
  });
  it("⭐ does not emit the map at all when no insert field is automated", () => {
    const lane = compileArrangementToLanes(arrangementWith({ automation: [{ parameter: "pan", points: [{ atBeats: 0, value: 0.5 }] }] }))[0]!.track;
    expect("insertByStep" in lane, "an empty map would be a key that means nothing").toBe(false);
  });
});
