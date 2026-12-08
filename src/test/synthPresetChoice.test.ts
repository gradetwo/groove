import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { DEFAULT_SYNTH_PRESETS } from "../audio/PolySynth";
import { GLOBAL_DEFAULT_PRESET_KEY, resolveInstrumentPresetKey } from "../audio/instrumentPresets";
describe("a synth track's preset, when one is chosen", () => {
  it("⭐ the explicit choice wins over the name and the role", () => {
    const key = Object.keys(DEFAULT_SYNTH_PRESETS)[0]!;
    expect(resolveInstrumentPresetKey("Bass", "bass", key)).toBe(key);
    expect(resolveInstrumentPresetKey(undefined, "lead", key)).toBe(key);
  });
  it("⭐ and an unknown key is ignored, so a project from another build still sounds", () => {
    expect(resolveInstrumentPresetKey(undefined, "bass", "aPresetThisBuildDoesNotHave")).toBe(resolveInstrumentPresetKey(undefined, "bass"));
    expect(resolveInstrumentPresetKey(undefined, "lead", "")).toBe(resolveInstrumentPresetKey(undefined, "lead"));
  });
  it("changes nothing when no choice is made", () => {
    expect(resolveInstrumentPresetKey(undefined, "lead")).toBe("analogLead");
    expect(resolveInstrumentPresetKey(undefined, "unknown-role")).toBe(GLOBAL_DEFAULT_PRESET_KEY);
  });
});
describe("pointing a synth track at a preset", () => {
  const track = (kind: string, id = "t1", instrument = "Bass") => ({ id, name: "Bass", kind, instrument }) as never;
  const arrangement = (tracks: unknown[]) => ({ tracks }) as never;
  it("⭐ writes the instrument onto a synth track", async () => {
    const { setTrackInstrument } = await import("../data/arrangementEdits");
    const after = setTrackInstrument(arrangement([track("synth")]), "t1", "warmPad") as { tracks: Array<{ instrument?: string }> };
    expect(after.tracks[0]?.instrument).toBe("warmPad");
    expect(resolveInstrumentPresetKey(after.tracks[0]?.instrument, "bass")).toBe("warmPad");
  });
  it("⭐ refuses to write it onto a drumkit or a sampler, whose sound is not a preset", async () => {
    const { setTrackInstrument } = await import("../data/arrangementEdits");
    for (const kind of ["drumkit", "sampler", "fx", "folder"]) {
      const after = setTrackInstrument(arrangement([track(kind)]), "t1", "warmPad") as { tracks: Array<{ instrument?: string }> };
      expect(after.tracks[0]?.instrument, `${kind} keeps its instrument`).toBe("Bass");
    }
  });
  it("ignores an empty name rather than blanking the track's sound", async () => {
    const { setTrackInstrument } = await import("../data/arrangementEdits");
    const after = setTrackInstrument(arrangement([track("synth")]), "t1", "   ") as { tracks: Array<{ instrument?: string }> };
    expect(after.tracks[0]?.instrument).toBe("Bass");
  });
});
describe("the preset chooser in the arrangement", () => {
  it("⭐ the track list draws it for synth tracks, and commits the command", () => {
    const list = readFileSync(resolve(__dirname, "../components/arrangement/TrackListV2.tsx"), "utf8");
    expect(list, "only a synth track gets the chooser").toMatch(/track\.kind === "synth" && onChangePreset/);
    expect(list, "with its own id").toContain("track-preset-${track.id}");
    expect(list, "and its options are the engine's preset names").toContain("presets!.map");
    const view = readFileSync(resolve(__dirname, "../components/arrangement/ArrangementViewV2.tsx"), "utf8");
    expect(view, "the view passes the preset names").toContain("presets={SYNTH_PRESET_KEYS}");
    expect(view, "and commits the command, so undo works").toContain("setTrackInstrumentCommand(trackId");
    expect(view, "the names come from the engine's table rather than a second list").toContain("Object.keys(DEFAULT_SYNTH_PRESETS)");
  });
});
describe("the factory-preset chooser in the arrangement", () => {
  it("⭐ the track list draws it for synth tracks, grouped, with its own id", () => {
    const list = readFileSync(resolve(__dirname, "../components/arrangement/TrackListV2.tsx"), "utf8");
    expect(list, "only a synth track gets it").toMatch(/track\.kind === "synth" && onChangeSynthPreset/);
    expect(list, "with its own id, distinct from the instrument one").toContain("track-synth-preset-${track.id}");
    expect(list, "grouped by category").toContain("<optgroup");
    expect(list, "grouped by the preset's own cat").toMatch(/preset\.cat\)/);
  });
  it("⭐ the view commits the patch command with the preset's share code", () => {
    const view = readFileSync(resolve(__dirname, "../components/arrangement/ArrangementViewV2.tsx"), "utf8");
    expect(view, "the library comes from the generated table").toContain("synthPresets={SYNTH_PRESETS}");
    expect(view, "the field written is gs1Patch, not instrument").toContain("setTrackGs1PatchCommand(trackId");
    expect(view, "and it writes the code, which is what the model holds").toContain("preset.shareCode");
  });
});
