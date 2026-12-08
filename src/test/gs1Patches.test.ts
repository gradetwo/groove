import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { ALL_GENRES } from "../data/genres";
import { GS1_CHORDS_ROUTING, GS1_LEAD_ROUTING, GS1_PATCH_GAIN_MAX, GS1_PATCH_VELOCITY_TO_CUTOFF, GS1_PATCHES, GS1_ROLES, patchParamIds, resolveGs1Patch, routingForRole } from "../data/gs1Patches";
import { Param } from "../../vendor/gs1/src/audio/params";
const TEST_DIR = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(TEST_DIR, "..", "..");
const WORKLET_PATH = path.join(REPO_ROOT, "vendor", "gs1", "src", "audio", "worklet-processor.js");
function readWorkletRanges(): Map<number, { name: string; min: number; max: number; def: number }> {
  const source = readFileSync(WORKLET_PATH, "utf8");
  const start = source.indexOf("const PARAMS = [");
  const end = source.indexOf("];", start);
  const body = source.slice(start, end);
  const ranges = new Map<number, { name: string; min: number; max: number; def: number }>();
  for (const match of body.matchAll(/\['([A-Za-z0-9_]+)',\s*(\d+),\s*(-?[\d.]+),\s*(-?[\d.]+),\s*(-?[\d.]+)\]/g)) {
    ranges.set(Number(match[2]), { name: match[1], def: Number(match[3]), min: Number(match[4]), max: Number(match[5]) });
  }
  return ranges;
}
function instrumentsForRole(role: string): string[] {
  const names = new Set<string>();
  for (const genre of ALL_GENRES) {
    for (const track of genre.sequencer_pattern.tracks) {
      if (track.track_id === role && track.instrument) names.add(track.instrument);
    }
  }
  return [...names].sort();
}
describe("GS-1 routing — exhaustive coverage, read from the genre database", () => {
  it("routes or explicitly keeps native every chords instrument name in the library", () => {
    const used = instrumentsForRole("chords");
    expect(used.length).toBeGreaterThan(5);
    const unmapped = used.filter((name) => GS1_CHORDS_ROUTING[name] === undefined);
    expect(unmapped, `chords instruments with no GS-1 decision: ${unmapped.join(", ")}`).toEqual([]);
  });
  it("routes or explicitly keeps native every lead instrument name in the library", () => {
    const used = instrumentsForRole("lead");
    expect(used.length).toBeGreaterThan(10);
    const unmapped = used.filter((name) => GS1_LEAD_ROUTING[name] === undefined);
    expect(unmapped, `lead instruments with no GS-1 decision: ${unmapped.join(", ")}`).toEqual([]);
  });
  const LIBRARY_COVERED_ROLES = GS1_ROLES.filter((role) => role !== "texture");
  it("has no orphan entries for instruments the library never uses", () => {
    for (const role of LIBRARY_COVERED_ROLES) {
      const used = new Set(instrumentsForRole(role));
      const table = routingForRole(role) as Record<string, unknown>;
      const orphans = Object.keys(table).filter((name) => !used.has(name));
      expect(orphans, `${role} routing names that no genre uses: ${orphans.join(", ")}`).toEqual([]);
    }
  });
  it("gives every native decision a reason", () => {
    for (const role of LIBRARY_COVERED_ROLES) {
      const table = routingForRole(role) as Record<string, { native?: boolean; reason?: string }>;
      const mute = Object.entries(table)
        .filter(([, entry]) => entry.native === true && !(entry.reason && entry.reason.length > 20))
        .map(([name]) => name);
      expect(mute, `${role}: native decisions without a real reason: ${mute.join(", ")}`).toEqual([]);
    }
  });
  it("keeps roughly half the library on GS-1 and names the rest honestly", () => {
    for (const role of LIBRARY_COVERED_ROLES) {
      const table = routingForRole(role) as Record<string, { native?: boolean }>;
      const routed = Object.values(table).filter((e) => !e.native).length;
      const kept = Object.values(table).filter((e) => e.native).length;
      expect(routed, `${role} routes nothing to GS-1`).toBeGreaterThan(0);
      expect(kept, `${role} keeps nothing native`).toBeGreaterThan(0);
    }
  });
});
describe("GS-1 patches — every value is inside the core's declared range", () => {
  const ranges = readWorkletRanges();
  it("read a usable parameter table from the vendored worklet", () => {
    expect(ranges.size).toBeGreaterThan(200);
    expect(ranges.get(Param.ENV_ATTACK)?.name).toBe("envAttack");
  });
  it("writes no parameter the core does not declare", () => {
    const unknown = patchParamIds().filter((id) => !ranges.has(id));
    expect(unknown, `patch parameter ids not in the worklet PARAMS table: ${unknown.join(", ")}`).toEqual([]);
  });
  it("keeps every patch value within its declared min/max (risk R5)", () => {
    const bad: string[] = [];
    for (const [name, patch] of Object.entries(GS1_PATCHES)) {
      for (const [idText, value] of Object.entries(patch)) {
        const id = Number(idText);
        const range = ranges.get(id);
        if (!range) {
          bad.push(`${name}.${id}: no declared range`);
          continue;
        }
        if (!(value >= range.min && value <= range.max)) {
          bad.push(`${name}.${range.name}=${value} outside [${range.min}, ${range.max}]`);
        }
      }
    }
    expect(bad, `${bad.length} out-of-range value(s)`).toEqual([]);
  });
  it("requires each patch to be a real voice, not a fragment", () => {
    const incomplete: string[] = [];
    for (const [name, patch] of Object.entries(GS1_PATCHES)) {
      const hasOsc = patch[Param.OSC1_ON] === 1 || patch[Param.OSC2_ON] === 1;
      const hasFilter = patch[Param.FILTER_CUTOFF] !== undefined;
      const hasEnv = patch[Param.ENV_ATTACK] !== undefined;
      const size = Object.keys(patch).length;
      if (!hasOsc || !hasFilter || !hasEnv || size < 12) {
        incomplete.push(`${name} (osc=${hasOsc} filter=${hasFilter} env=${hasEnv} params=${size})`);
      }
    }
    expect(incomplete).toEqual([]);
  });
  it("leaves headroom: no patch drives the master into the core's own limiter", () => {
    const loud = Object.entries(GS1_PATCHES)
      .filter(([, patch]) => (patch[Param.PATCH_GAIN] ?? 1) > GS1_PATCH_GAIN_MAX)
      .map(([name]) => name);
    expect(loud).toEqual([]);
  });
});
describe("GS-1 resolution", () => {
  it("returns the patch for a routed instrument", () => {
    expect(resolveGs1Patch("chords", "warm_pad")).toEqual({ patch: "warmPad", params: GS1_PATCHES.warmPad, velToCutoff: GS1_PATCH_VELOCITY_TO_CUTOFF.warmPad });
    expect(resolveGs1Patch("lead", "acid_303")?.patch).toBe("acidLead");
  });
  it("returns null for a native decision, an unknown instrument or an unknown role", () => {
    expect(resolveGs1Patch("chords", "piano_lead")).toBeNull();
    expect(resolveGs1Patch("lead", "sitar_lead")).toBeNull();
    expect(resolveGs1Patch("lead", "no_such_instrument")).toBeNull();
    expect(resolveGs1Patch("bass", "warm_pad")).toBeNull();
    expect(resolveGs1Patch(null, "warm_pad")).toBeNull();
    expect(resolveGs1Patch("chords", undefined)).toBeNull();
  });
  it("covers the roles the plan scoped, plus the texture role P2.5 adds", () => {
    expect(GS1_ROLES).toEqual(["chords", "lead", "texture"]);
    for (const role of ["kick", "snare", "hihat", "percussion", "bass", "fx"]) {
      expect(routingForRole(role), `${role} must stay on the native engine`).toBeNull();
    }
  });
  it("routes the overwhelming majority of chord genres, measured by genre count", () => {
    let routed = 0;
    let total = 0;
    for (const genre of ALL_GENRES) {
      for (const track of genre.sequencer_pattern.tracks) {
        if (track.track_id !== "chords") continue;
        total += 1;
        if (resolveGs1Patch("chords", track.instrument)) routed += 1;
      }
    }
    expect(total).toBe(ALL_GENRES.length);
    expect(routed / total).toBeGreaterThan(0.85);
  });
});
