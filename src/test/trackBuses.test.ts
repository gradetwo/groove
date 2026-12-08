import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { GROUP_BUS_ROLES, resolveGroupBus } from "../audio/trackBuses";
import { DRUM_PARALLEL_BLEND } from "../audio/masterGraph";
import { MIX_TRACK_IDS } from "../data/genreMix";
const TEST_DIR = path.dirname(fileURLToPath(import.meta.url));
const SRC_DIR = path.resolve(TEST_DIR, "..");
const read = (relative: string) => readFileSync(path.join(SRC_DIR, relative), "utf8");
describe("role → group bus", () => {
  it("puts every known role on the documented bus", () => {
    for (const { role, bus } of GROUP_BUS_ROLES) {
      expect(resolveGroupBus(role), role).toBe(bus);
    }
  });
  it("covers all eight sequencer roles exactly once", () => {
    const mapped = GROUP_BUS_ROLES.map((r) => r.role).sort();
    expect(mapped).toEqual([...MIX_TRACK_IDS].sort());
    expect(new Set(mapped).size).toBe(mapped.length);
  });
  it("splits the roles four and four", () => {
    const drums = GROUP_BUS_ROLES.filter((r) => r.bus === "drum").map((r) => r.role);
    expect(drums).toEqual(["kick", "snare", "hihat", "percussion"]);
  });
  it("falls back to the name for a track with no standard id", () => {
    expect(resolveGroupBus("", "Kick Drum")).toBe("drum");
    expect(resolveGroupBus(undefined, "open hat")).toBe("drum");
    expect(resolveGroupBus("", "shaker")).toBe("drum");
    expect(resolveGroupBus("", "mystery")).toBe("music");
    expect(resolveGroupBus(null, null)).toBe("music");
    expect(resolveGroupBus("custom-role")).toBe("music");
  });
  it("is case- and whitespace-insensitive for ids", () => {
    expect(resolveGroupBus(" KICK ")).toBe("drum");
    expect(resolveGroupBus("Snare")).toBe("drum");
    expect(resolveGroupBus("BASS")).toBe("music");
  });
});
describe("E-11 topology — a track reaches the fader only through a bus", () => {
  it("the live engine routes every strip path through a bus, not to the fader", () => {
    const source = read("audio/AudioEngine.ts");
    const routed =
      source.match(/^[ \t]*(spatialPanner|panner|stripOut)\.connect\(this\.busInputFor\(i\)\);/gm) ?? [];
    expect(routed.length).toBe(3);
    for (const dead of ["spatialPanner.connect(this.masterGain)", "panner.connect(this.masterGain)", "stripOut.connect(this.masterGain)"]) {
      expect(source, `stale direct connection: ${dead}`).not.toContain(dead);
    }
  });
  it("the offline renderer routes through the same decision function", () => {
    const source = read("audio/WavExporter.ts");
    expect(source).toContain("resolveGroupBus(pattern.tracks[t]?.track_id, pattern.tracks[t]?.name)");
    expect(source).toMatch(/tPan\.connect\(bus === "drum" \? graph\.drumBusInput : graph\.musicBusInput\)/);
    expect(source).not.toMatch(/tPan\.connect\(masterGain\)/);
  });
  it("both engines take the bus from the shared graph builder", () => {
    const graph = read("audio/masterGraph.ts");
    expect(graph).toContain("const drumBusInput = ctx.createGain();");
    expect(graph).toContain("const musicBusInput = ctx.createGain();");
    expect(graph).toContain("drumGlue.connect(masterGain);");
    expect(graph).toContain("musicGlue.connect(masterGain);");
    expect(graph).toContain("drumParallelGain.connect(masterGain);");
  });
  it("leaves the metronome out of the buses", () => {
    const source = read("audio/AudioEngine.ts");
    expect(source).toMatch(/gain\.connect\(this\.masterGain\);\n\n {4}osc\.start\(time\);/);
  });
});
describe("E-11 glue is glue, not a limiter", () => {
  const graph = read("audio/masterGraph.ts");
  const numberAfter = (needle: string): number => {
    const match = graph.match(new RegExp(`${needle}\\.value = (-?[\\d.]+)`));
    expect(match, `could not read ${needle}`).toBeTruthy();
    return Number(match![1]);
  };
  it("uses low ratios and slow attacks on both buses", () => {
    expect(numberAfter("drumGlue.ratio")).toBeLessThanOrEqual(4);
    expect(numberAfter("musicGlue.ratio")).toBeLessThanOrEqual(3);
    expect(numberAfter("drumGlue.attack")).toBeGreaterThanOrEqual(0.005);
    expect(numberAfter("musicGlue.attack")).toBeGreaterThanOrEqual(0.02);
  });
  it("keeps the music bus gentler than the drum bus", () => {
    expect(numberAfter("musicGlue.ratio")).toBeLessThan(numberAfter("drumGlue.ratio"));
    expect(numberAfter("musicGlue.attack")).toBeGreaterThan(numberAfter("drumGlue.attack"));
  });
  it("blends the parallel drum path in at a low, documented level", () => {
    expect(DRUM_PARALLEL_BLEND).toBeGreaterThan(0);
    expect(DRUM_PARALLEL_BLEND).toBeLessThanOrEqual(0.3);
    expect(numberAfter("drumParallel.ratio")).toBeGreaterThanOrEqual(6);
    expect(numberAfter("drumParallel.threshold")).toBeLessThan(numberAfter("drumGlue.threshold"));
  });
  it("makes no ceiling claim of its own", () => {
    const section = graph.slice(graph.indexOf("const drumBusInput"), graph.indexOf("const fxRack"));
    expect(section).not.toMatch(/ceiling|limiter/i);
  });
});
