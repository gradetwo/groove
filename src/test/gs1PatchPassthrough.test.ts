import { afterEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";
const recorded = vi.hoisted(() => ({ hosts: 0, patches: [] as Array<Record<number, number>>, setParams: [] as number[][], routes: [] as number[][], noteOnAt: [] as number[][] }));
vi.mock("../audio/gs1/Gs1Host", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../audio/gs1/Gs1Host")>();
  return {
    ...actual,
    createGs1Host: async () => {
      recorded.hosts += 1;
      const written = new Map<number, number>();
      const host = {
        scheduledNoteLatencyFrames: 128,
        ready: Promise.resolve({ abi: GS1_EXPECTED_ABI, variant: "simd" }),
        output: { connect: () => undefined },
        noteOnAt: (note: number, velocity: number, atFrame: number, pan?: number) =>
          recorded.noteOnAt.push([note, velocity, atFrame, pan ?? 0]),
        noteOffAt: () => undefined,
        setTuningNote: () => undefined,
        setPatch: (values: Record<number, number>) => {
          recorded.patches.push({ ...values });
          for (const [id, value] of Object.entries(values)) written.set(Number(id), value);
        },
        setParam: (id: number, value: number) => {
          written.set(id, value);
          recorded.setParams.push([id, value]);
        },
        getParam: (id: number) => written.get(id),
        setModRoute: (slot: number, src: number, dst: number, amount: number, enabled: boolean) =>
          recorded.routes.push([slot, src, dst, amount, enabled ? 1 : 0]),
        importSample: () => Promise.resolve({ has: true, code: 0 }),
        allNotesOff: () => undefined,
        dispose: () => undefined,
        onAnalysis: () => () => undefined,
      };
      return host;
    },
  };
});
setGs1OfflineCapability("usable");
import { GS1_EXPECTED_ABI } from "../audio/gs1/Gs1Host";
import { renderPatternOffline } from "../audio/WavExporter";
import { DEFAULT_GS1_ROUTING_ENABLED, applyGs1VoiceRoutes, planGs1Notes, resolveGs1Lane, setGs1RoutingEnabled } from "../audio/gs1/gs1Tracks";
import { decodeGs1PatchCode } from "../audio/gs1/gs1PatchCode";
import { setGs1OfflineCapability } from "../audio/gs1/gs1OfflineCapability";
import { Gs1VoicePool } from "../audio/gs1/Gs1VoicePool";
import { GS1_PATCHES, GS1_PATCH_VELOCITY_TO_CUTOFF, gs1VelocityRoute } from "../data/gs1Patches";
import { DEFAULT_PARAMS } from "../../vendor/gs1/src/audio/params";
import { fingerprintChannels, fingerprintDistance } from "./helpers/timbre";
import { installFakeOfflineAudioContext } from "./helpers/fakeAudio";
import { validatePattern } from "../../mcp/pattern";
import { clearMcpArrangements, createMcpArrangement, getMcpTrack } from "../../mcp/arrangement";
import { TOOLS } from "../../mcp/registry";
import type { SequencerPattern } from "../types/genre";
setGs1OfflineCapability("usable");
const SR = 48000;
const ACID_CODE =
  "gs1.1.eyJzIjo0LCJ2IjpbMC43NSwxLDIsLTEyLDcsMC44LDAuNSwwLDMsLTEyLC02LDAuMiwwLjUsMCw4MDAsMC44NSwwLjU1LDAuNzUsMCwwLjAwMiwwLjE0LDAuMiwwLjEyLDAsMCw0LjYsMC4zMiwwLDAsMCwwLjQ1LDAuMSwwLDIsMC4zNSwwLjIyLDAsMTIwLDIsMCwwLDAsMCwwLDAuNSwwLjYsMC40LDAsMC4zLDAuNSwwLjQsMCwwLjQsMC42LDAuNSwwLDAuNCwwLjYsMC4wMSwwLjMsMC41LDAuMywwLDEsMC41LDAuMywwLDAuMzUsMC44LDAuMDEyLDEsMC4zNSwxLDAuMzUsMCwwLDAsMCwyLjgxLDAsMC4zNSwwLDEsMiwzLDQsNSw2LDAsMCwwLDAsMCwwLDAsMSw2MCwwLDAsMSwwLDEsMiwzLDQsNSw2LDEsMSwxLDEsMSwxLDAsMCwwLDAsMCwwLDEsMSwxLDEsMSwxLDAsMCwwLDAsMCwxLDEsMSwxLDEsMSwxLDAsMCwwLDAsMC40LDAsMC40LDAsMCwwLDAsOTAwMCwwLjI1LDAuMTUsMC41LDAsOCw0LDAuNSwxLDAsMCwyMDAsMCwxMDAwLDAuOSwwLDQwMDAsMSwwLDAsMCwwLDAsMCwwLDAsMCwwLDAsMCwwLDAsMCwwLDEsLTIsLTIsLTIsLTIsLTIsLTIsLTIsLTIsLTIsLTIsLTIsLTIsLTIsLTIsLTIsLTIsLTIsLTIsLTIsLTIsLTIsLTIsLTIsLTIsMCwwLDAsMCwwLDAsMCwwLDAsMCwwLDAsMCwwLDAsMCwwXSwiciI6W1swLDAsMC44LDFdLFsyLDAsMC41NSwxXSxbMCwxLDAuMTgsMF0sWzMsMCwwLjQsMF1dfQ";
function layeredCode(): string {
  const payload = { s: 4, v: [0.75], p2: [0.5] };
  return "gs1.1." + btoa(JSON.stringify(payload)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
function makePattern(gs1Patch?: string): SequencerPattern {
  const steps = 16;
  const track = (track_id: string, name: string, instrument: string, pitch: number) => ({
    track_id,
    name,
    instrument,
    steps: [1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
    velocity: new Array(steps).fill(100),
    pitch: [pitch, ...new Array(steps - 1).fill(0)],
    gate: new Array(steps).fill(0.8),
    volume: 0.8,
    pan: 0,
    mute: false,
    solo: false,
  });
  const chords = track("chords", "Chords", "warm_pad", 60);
  return {
    genre_id: "chicago-house",
    bpm: 120,
    swing: 0,
    scale: "C minor",
    totalSteps: steps,
    tracks: [gs1Patch === undefined ? chords : { ...chords, gs1Patch }] as SequencerPattern["tracks"],
  };
}
let restore: (() => void) | null = null;
afterEach(() => {
  restore?.();
  restore = null;
  setGs1RoutingEnabled(DEFAULT_GS1_ROUTING_ENABLED);
  recorded.hosts = 0;
  recorded.patches.length = 0;
  recorded.setParams.length = 0;
  recorded.routes.length = 0;
  recorded.noteOnAt.length = 0;
});
describe("the synth's share code is the format this renderer reads", () => {
  it("decodes a code produced by the synth's own encoder", () => {
    const decoded = decodeGs1PatchCode(ACID_CODE);
    expect(decoded.ok, decoded.ok ? "" : decoded.problem).toBe(true);
    if (!decoded.ok) return;
    expect(Object.keys(decoded.patch.params).length).toBe(Object.keys(DEFAULT_PARAMS).length);
    expect(decoded.patch.routes.length).toBe(4);
    expect(decoded.patch.params).not.toEqual({ ...DEFAULT_PARAMS });
  });
  it("refuses what upstream's decodePatch refuses, with a reason instead of null", () => {
    for (const bad of [
      "",
      "not a code at all",
      "gs1.1.not!base64!",
      "gs1.1." + btoa("not json").replace(/=+$/, ""),
      "gs1.1." + btoa('{"s":4}').replace(/=+$/, ""), // no `v`
      "gs1.1." + btoa('{"s":99,"v":[0.5]}').replace(/=+$/, ""), // newer schema
      "gs1.2.AAAA", // a deflated arrangement code
      layeredCode(), // a second layer this renderer cannot play
    ]) {
      const decoded = decodeGs1PatchCode(bad);
      expect(decoded.ok, `"${bad.slice(0, 24)}" should be refused`).toBe(false);
      if (!decoded.ok) expect(decoded.problem.length).toBeGreaterThan(10);
    }
  });
  it("names the lane when validate_pattern sees a code it cannot read", () => {
    const validation = validatePattern(makePattern("gs1.1.@@@not-a-code"));
    expect(validation.ok).toBe(false);
    expect(
      validation.problems.some((problem) => problem.includes('track "chords"') && problem.includes("GS-1 patch")),
      JSON.stringify(validation.problems)
    ).toBe(true);
  });
});
describe("a lane carrying a valid code renders with it, and the audio measurably changes", () => {
  it("hands the host the code's parameters — not the instrument table's patch", async () => {
    restore = installFakeOfflineAudioContext();
    setGs1RoutingEnabled(true);
    await renderPatternOffline(makePattern(ACID_CODE), { bars: 1, sampleRate: SR });
    const decoded = decodeGs1PatchCode(ACID_CODE);
    expect(decoded.ok).toBe(true);
    if (!decoded.ok) return;
    expect(recorded.patches.length).toBeGreaterThan(0);
    expect(recorded.patches[0]).toEqual(decoded.patch.params);
    expect(recorded.patches[0]).not.toEqual(GS1_PATCHES.warmPad);
  });
  it("changes the core's own output measurably — measured, not asserted by a flag", () => {
    const decoded = decodeGs1PatchCode(ACID_CODE);
    expect(decoded.ok).toBe(true);
    if (!decoded.ok) return;
    const velocity = gs1VelocityRoute(GS1_PATCH_VELOCITY_TO_CUTOFF.warmPad);
    const tableRoutes = velocity ? [{ ...velocity, enabled: true }] : null;
    const table = renderThroughCore(GS1_PATCHES.warmPad, tableRoutes);
    const code = renderThroughCore(decoded.patch.params, decoded.patch.routes);
    expect(table.length).toBe(code.length);
    const tablePrint = fingerprintChannels([table], SR);
    const codePrint = fingerprintChannels([code], SR);
    const shapeDistanceDb = fingerprintDistance(tablePrint, codePrint);
    const centroidRatio = codePrint.centroidHz / tablePrint.centroidHz;
    expect(tablePrint.rmsDb).toBeGreaterThan(-40);
    expect(codePrint.rmsDb).toBeGreaterThan(-40);
    console.log(
      `[gs1-patch-passthrough] fingerprint distance ${shapeDistanceDb.toFixed(2)} dB, ` +
        `centroid ${tablePrint.centroidHz.toFixed(0)} Hz → ${codePrint.centroidHz.toFixed(0)} Hz (×${centroidRatio.toFixed(2)})`
    );
    expect(shapeDistanceDb, "the two patches must differ in spectral shape").toBeGreaterThan(3);
    expect(centroidRatio, "the share code's patch must have a measurably different centroid").toBeGreaterThan(1.25);
  });
});
describe("a corrupt code is a reported problem naming the lane, never silence", () => {
  it("reports it from the render, and does not build a host around a guess", async () => {
    restore = installFakeOfflineAudioContext();
    setGs1RoutingEnabled(true);
    const problems: string[] = [];
    await renderPatternOffline(makePattern("gs1.1.this-is-not-base64!!"), {
      bars: 1,
      sampleRate: SR,
      onGs1PatchProblems: (rows) => problems.push(...rows),
    });
    expect(problems.length).toBe(1);
    expect(problems[0]).toContain("chords");
    expect(problems[0]).toMatch(/base64url|share code|patch/i);
    expect(recorded.patches.length).toBe(0);
  });
});
describe("the single resolution seam", () => {
  it("hands note planning the very voice host creation used", () => {
    const lane = resolveGs1Lane("chords", "warm_pad", null, ACID_CODE);
    expect(lane.kind).toBe("voice");
    if (lane.kind !== "voice") return;
    const voice = lane.voice;
    const planned = planGs1Notes({ role: "chords", instrument: "warm_pad", voice, notes: [{ note: 60, time: 0, duration: 0.25, velocity: 0.8 }], sampleRate: SR });
    expect(planned).not.toBeNull();
    expect(planned!.params).toBe(voice.params);
    expect(planned!.patchKey).toBe(ACID_CODE);
    const independentlyResolved = planGs1Notes({ role: "chords", instrument: "warm_pad", notes: [{ note: 60, time: 0, duration: 0.25, velocity: 0.8 }], sampleRate: SR });
    expect(independentlyResolved!.patch).toBe("warmPad");
    expect(independentlyResolved!.params).not.toBe(voice.params);
  });
  it("the room and the file push the same patch for a lane that carries a code", async () => {
    restore = installFakeOfflineAudioContext();
    setGs1RoutingEnabled(true);
    const notes = [{ note: 60, time: 0, duration: 0.25, velocity: 0.8 }];
    await renderPatternOffline(makePattern(ACID_CODE), { bars: 1, sampleRate: SR });
    const offlinePatch = recorded.patches[0];
    expect(offlinePatch).toBeTruthy();
    const livePushes: Array<Record<number, number>> = [];
    const pool = new Gs1VoicePool({ sampleRate: SR } as BaseAudioContext, {
      createHost: (async () => ({
        scheduledNoteLatencyFrames: 128,
        ready: Promise.resolve({ abi: GS1_EXPECTED_ABI, variant: "simd" }),
        output: { connect: () => undefined },
        noteOnAt: () => undefined,
        noteOffAt: () => undefined,
        setTuningNote: () => undefined,
        setPatch: (values: Record<number, number>) => livePushes.push({ ...values }),
        setModRoute: () => undefined,
        importSample: () => Promise.resolve({ has: true, code: 0 }),
        allNotesOff: () => undefined,
        dispose: () => undefined,
        onAnalysis: () => () => undefined,
      })) as never,
    });
    await pool.ensureTrack(0, "chords", "warm_pad", {} as AudioNode);
    expect(pool.tryPlay(0, "chords", "warm_pad", notes, {} as AudioNode, ACID_CODE)).toBe(true);
    expect(livePushes.length).toBe(1);
    expect(livePushes[0]).toEqual(offlinePatch);
    pool.dispose();
  });
  it("writes a code's own routes instead of the table patch's velocity response", () => {
    const writes: number[][] = [];
    const host = { setModRoute: (slot: number, src: number, dst: number, amount: number, enabled: boolean) => writes.push([slot, src, dst, amount, enabled ? 1 : 0]) };
    const lane = resolveGs1Lane("chords", "warm_pad", null, ACID_CODE);
    expect(lane.kind).toBe("voice");
    if (lane.kind !== "voice") return;
    applyGs1VoiceRoutes(host, lane.voice);
    expect(writes.length).toBe(8);
    expect(writes[0]).toEqual([0, lane.voice.routes![0].src, lane.voice.routes![0].dst, lane.voice.routes![0].amount, 1]);
    writes.length = 0;
    applyGs1VoiceRoutes(host, { velToCutoff: 1.2 });
    expect(writes.length).toBe(8);
    expect(writes[0][3]).toBeCloseTo(0.3, 5);
    expect(writes[1]).toEqual([1, 0, 0, 0, 0]);
  });
});
describe("the resolver's overrides reach the host the exporter and the pool build", () => {
  const overriddenPattern = () => {
    const pattern = makePattern(ACID_CODE);
    pattern.tracks[0].gs1PatchOverrides = { parameters: { FILTER_CUTOFF: 700 }, routes: undefined };
    return pattern;
  };
  it("applies a lane's overrides to the offline render's host, on top of the untouched code", async () => {
    restore = installFakeOfflineAudioContext();
    setGs1RoutingEnabled(true);
    await renderPatternOffline(overriddenPattern(), { bars: 1, sampleRate: SR });
    const decoded = decodeGs1PatchCode(ACID_CODE);
    expect(decoded.ok).toBe(true);
    if (!decoded.ok) return;
    expect(recorded.patches[0]).toEqual(decoded.patch.params);
    expect(recorded.setParams).toContainEqual([14, 700]);
    expect(recorded.setParams.filter(([id]) => id !== 14)).toEqual([]);
  });
  it("applies a lane's overrides to the live pool's host too, so the room is not a second sound", async () => {
    setGs1RoutingEnabled(true);
    const notes = [{ note: 60, time: 0, duration: 0.25, velocity: 0.8 }];
    const pushes: Array<Record<number, number>> = [];
    const params: number[][] = [];
    const pool = new Gs1VoicePool({ sampleRate: SR } as BaseAudioContext, {
      createHost: (async () => ({
        scheduledNoteLatencyFrames: 128,
        ready: Promise.resolve({ abi: GS1_EXPECTED_ABI, variant: "simd" }),
        output: { connect: () => undefined },
        noteOnAt: () => undefined,
        noteOffAt: () => undefined,
        setTuningNote: () => undefined,
        setPatch: (values: Record<number, number>) => pushes.push({ ...values }),
        setParam: (id: number, value: number) => params.push([id, value]),
        getParam: () => undefined,
        setModRoute: () => undefined,
        importSample: () => Promise.resolve({ has: true, code: 0 }),
        allNotesOff: () => undefined,
        dispose: () => undefined,
        onAnalysis: () => () => undefined,
      })) as never,
    });
    const overrides = { parameters: { FILTER_CUTOFF: 700 } };
    await pool.ensureTrack(0, "chords", "warm_pad", {} as AudioNode);
    expect(pool.tryPlay(0, "chords", "warm_pad", notes, {} as AudioNode, ACID_CODE, overrides)).toBe(true);
    expect(pushes.length).toBe(1);
    expect(params).toContainEqual([14, 700]);
    expect(pool.tryPlay(0, "chords", "warm_pad", notes, {} as AudioNode, ACID_CODE, { parameters: { FILTER_CUTOFF: 900 } })).toBe(true);
    expect(pushes.length).toBe(2);
    expect(params).toContainEqual([14, 900]);
    pool.dispose();
  });
});
describe("the tool a caller uses to put a patch on a track", () => {
  const tool = TOOLS.find((candidate) => candidate.name === "apply_gs1_patch")!;
  it("stores a valid code on the track, and clears on null", async () => {
    clearMcpArrangements();
    const summary = createMcpArrangement({ genreId: "chicago-house" });
    const arrangementId = summary.arrangementId;
    const result = (await tool.handler({ arrangementId, trackId: "chords", patch: ACID_CODE })) as { patch: { parametersChanged: number }; };
    expect(getMcpTrack(arrangementId, "chords")!.gs1Patch).toBe(ACID_CODE);
    expect(result.patch.parametersChanged).toBeGreaterThan(0);
    await tool.handler({ arrangementId, trackId: "chords", patch: null });
    expect(getMcpTrack(arrangementId, "chords")!.gs1Patch).toBeUndefined();
  });
  it("refuses a corrupt code with the track named, rather than storing it", async () => {
    clearMcpArrangements();
    const summary = createMcpArrangement({ genreId: "chicago-house" });
    const response = (await tool.handler({ arrangementId: summary.arrangementId, trackId: "chords", patch: "gs1.1.!!!" })) as { isError?: boolean; };
    expect(response.isError).toBe(true);
    expect(JSON.stringify(response)).toContain("chords");
    expect(JSON.stringify(response)).toMatch(/base64url|share code/i);
  });
});
function vendorRoot(): string {
  try {
    if (import.meta.url.startsWith("file:")) {
      return path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../vendor/gs1");
    }
  } catch {
    /* jsdom may hand back an http URL */
  }
  return path.resolve(process.cwd(), "vendor/gs1");
}
const CORE_PATH = path.join(vendorRoot(), "src/generated/synth_core.wasm");
interface CoreExports {
  memory: WebAssembly.Memory;
  gs_init(sampleRate: number, maxVoices: number): void;
  gs_set_param(id: number, value: number): void;
  gs_set_mod_route(slot: number, src: number, dst: number, amount: number, enabled: number): void;
  gs_note_on(note: number, velocity: number): void;
  gs_all_notes_off(): void;
  gs_process(frames: number): void;
  gs_left_ptr(): number;
}
function renderThroughCore(params: Record<number, number>, routes: Array<{ src: number; dst: number; amount: number; enabled: boolean }> | null): Float32Array {
  const bytes = readFileSync(CORE_PATH);
  const ex = new WebAssembly.Instance(new WebAssembly.Module(bytes), {}).exports as unknown as CoreExports;
  ex.gs_init(SR, 16);
  for (const [id, value] of Object.entries(DEFAULT_PARAMS)) ex.gs_set_param(Number(id), value);
  for (const [id, value] of Object.entries(params)) ex.gs_set_param(Number(id), value);
  for (let slot = 0; slot < 8; slot += 1) {
    const route = routes?.[slot];
    ex.gs_set_mod_route(slot, route?.src ?? 0, route?.dst ?? 0, route?.amount ?? 0, route?.enabled ? 1 : 0);
  }
  ex.gs_all_notes_off();
  ex.gs_note_on(69, 0.9);
  const blocks = 400;
  const out = new Float32Array(blocks * 128);
  for (let block = 0; block < blocks; block += 1) {
    ex.gs_process(128);
    out.set(new Float32Array(ex.memory.buffer, ex.gs_left_ptr(), 128), block * 128);
  }
  ex.gs_all_notes_off();
  return out;
}
