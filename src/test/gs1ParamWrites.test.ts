import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { ACID_SHARE_CODE } from "./fixtures/gs1_share_code.mjs";
import { createGs1Host, GS1_DEFAULT_POLYPHONY, GS1_EXPECTED_ABI, GS1_PROCESSOR_NAME, resetGs1CoreCache } from "../audio/gs1/Gs1Host";
import { DEFAULT_GS1_ROUTING_ENABLED, applyGs1Voice, applyGs1VoiceRoutes, planGs1Notes, resolveGs1Lane, setGs1RoutingEnabled } from "../audio/gs1/gs1Tracks";
import { decodeGs1PatchCode } from "../audio/gs1/gs1PatchCode";
import { gs1ParameterReadings, gs1RouteReadings, resolveGs1PatchOverrides } from "../audio/gs1/gs1ParamOverrides";
import { DEFAULT_PARAMS, PARAM_NAMES, PARAM_SPECS, Param, type ParamId } from "../../vendor/gs1/src/audio/params";
import { fingerprintChannels, fingerprintDistance } from "./helpers/timbre";
import { validatePattern } from "../../mcp/pattern";
import { clearMcpArrangements, createMcpArrangement, getMcpArrangement, getMcpTrack } from "../../mcp/arrangement";
import { compileArrangementToPattern } from "../data/arrangementCompile";
import { TOOLS } from "../../mcp/registry";
import type { SequencerPattern } from "../types/genre";
const SR = 48000;
const PARAM_IDS: number[] = Object.keys(DEFAULT_PARAMS) .map(Number)
  .sort((a, b) => a - b);
const EMPTY_WASM = new Uint8Array([0x00, 0x61, 0x73, 0x6d, 0x01, 0x00, 0x00, 0x00]);
class FakeAudioParam {
  value = 0;
  constructor(public readonly name: string) {}
}
class FakeAudioParamMap {
  private readonly params = new Map<string, FakeAudioParam>();
  constructor(names: string[]) {
    for (const name of names) this.params.set(name, new FakeAudioParam(name));
  }
  get(name: string): FakeAudioParam | undefined {
    return this.params.get(name);
  }
}
class FakeGainNode {
  gain = { value: 1 };
  connect(target: unknown) {
    return target;
  }
  disconnect() {
    return undefined;
  }
}
class FakeAudioWorkletNode {
  static instances: FakeAudioWorkletNode[] = [];
  static lastMessageSeen: Array<Record<string, unknown>> = [];
  port = {
    onmessage: null as ((event: { data: unknown }) => void) | null,
    postMessage: (message: Record<string, unknown>) => {
      FakeAudioWorkletNode.lastMessageSeen.push(message);
    },
    emit(data: unknown) {
      this.onmessage?.({ data });
    },
  };
  parameters: FakeAudioParamMap;
  constructor(
    public readonly context: unknown,
    public readonly name: string,
    public readonly options: { processorOptions?: Record<string, unknown> } = {}
  ) {
    this.parameters = new FakeAudioParamMap(Object.values(PARAM_NAMES) as string[]);
    FakeAudioWorkletNode.instances.push(this);
  }
  connect(target: unknown) {
    return target;
  }
  disconnect() {
    return undefined;
  }
}
function makeContext() {
  return {
    sampleRate: 44100,
    audioWorklet: { addModule: vi.fn(async () => undefined) },
    createGain: () => new FakeGainNode(),
  } as unknown as BaseAudioContext;
}
const okFetch = () =>
  vi.fn(async () => ({ ok: true, status: 200, arrayBuffer: async () => EMPTY_WASM.buffer }));
let originalWorkletNode: unknown;
let originalFetch: unknown;
const liveHosts: Array<{ dispose: () => void }> = [];
beforeEach(() => {
  resetGs1CoreCache();
  FakeAudioWorkletNode.instances = [];
  FakeAudioWorkletNode.lastMessageSeen = [];
  originalWorkletNode = (globalThis as Record<string, unknown>).AudioWorkletNode;
  originalFetch = (globalThis as Record<string, unknown>).fetch;
  (globalThis as Record<string, unknown>).AudioWorkletNode = FakeAudioWorkletNode;
  (globalThis as Record<string, unknown>).fetch = okFetch();
});
afterEach(() => {
  for (const host of liveHosts.splice(0)) host.dispose();
  (globalThis as Record<string, unknown>).AudioWorkletNode = originalWorkletNode;
  (globalThis as Record<string, unknown>).fetch = originalFetch;
  setGs1RoutingEnabled(DEFAULT_GS1_ROUTING_ENABLED);
  vi.restoreAllMocks();
});
async function bootHost() {
  const before = FakeAudioWorkletNode.instances.length;
  const pending = createGs1Host({ context: makeContext(), processorUrl: "/fake-worklet.js", simdUrl: "/fake-simd.wasm", scalarUrl: "/fake-scalar.wasm" });
  await vi.waitFor(() => expect(FakeAudioWorkletNode.instances.length).toBeGreaterThan(before));
  const node = FakeAudioWorkletNode.instances[FakeAudioWorkletNode.instances.length - 1];
  node.port.emit({ type: "ready", abi: GS1_EXPECTED_ABI });
  const host = await pending;
  await host.ready;
  liveHosts.push(host);
  return { host, node };
}
function hostParams(host: { getParam: (id: number) => number | undefined }): Record<number, number | undefined> {
  const out: Record<number, number | undefined> = {};
  for (const id of PARAM_IDS) out[id] = host.getParam(id);
  return out;
}
function engineParams(node: FakeAudioWorkletNode): Record<number, number> {
  const out: Record<number, number> = {};
  for (const id of PARAM_IDS) {
    const name = PARAM_NAMES[id as ParamId];
    const param = name === undefined ? undefined : node.parameters.get(name);
    out[id] = param?.value ?? Number.NaN;
  }
  return out;
}
function movedIds(
  before: Record<number, number | undefined>,
  after: Record<number, number | undefined>
): number[] {
  const moved: number[] = [];
  for (const id of PARAM_IDS) if (before[id] !== after[id]) moved.push(id);
  return moved;
}
function voiceFor(overrides?: unknown) {
  const lane = resolveGs1Lane("chords", "warm_pad", null, ACID_SHARE_CODE, overrides);
  expect(lane.kind, lane.kind === "problem" ? lane.problem : "").toBe("voice");
  if (lane.kind !== "voice") throw new Error("unreachable");
  return lane.voice;
}
describe("a per-parameter write reaches the engine, and the engine reads it back", () => {
  it("setParam then getParam returns the override — on a real host, and on the AudioParam it wrote", async () => {
    const { host, node } = await bootHost();
    const decoded = decodeGs1PatchCode(ACID_SHARE_CODE);
    expect(decoded.ok).toBe(true);
    if (!decoded.ok) return;
    applyGs1Voice(host, voiceFor());
    const before = host.getParam(Param.FILTER_CUTOFF);
    expect(before).toBe(decoded.patch.params[Param.FILTER_CUTOFF]);
    applyGs1Voice(host, voiceFor({ parameters: { FILTER_CUTOFF: 700 } }));
    expect(host.getParam(Param.FILTER_CUTOFF)).toBe(700);
    const paramName = PARAM_NAMES[Param.FILTER_CUTOFF as ParamId];
    expect(node.parameters.get(paramName)?.value).toBe(700);
    console.log(
      `[gs1-param-writes] FILTER_CUTOFF ${String(before)} -> ${String(host.getParam(Param.FILTER_CUTOFF))} ` +
        `(AudioParam "${paramName}" = ${String(node.parameters.get(paramName)?.value)})`
    );
  });
  it("names a parameter by enum name or by id, and refuses names the engine does not have", () => {
    const byName = resolveGs1PatchOverrides({ parameters: { FILTER_CUTOFF: 700 } });
    const byId = resolveGs1PatchOverrides({ parameters: { "14": 700 } });
    const lower = resolveGs1PatchOverrides({ parameters: { filter_cutoff: 700 } });
    expect(byName.ok && byId.ok && lower.ok).toBe(true);
    if (!byName.ok || !byId.ok || !lower.ok) return;
    expect(byName.overrides.parameters[0].id).toBe(Param.FILTER_CUTOFF);
    expect(byId.overrides.parameters.map(({ id, value }) => ({ id, value }))).toEqual(
      byName.overrides.parameters.map(({ id, value }) => ({ id, value }))
    );
    expect(lower.overrides.parameters[0].id).toBe(Param.FILTER_CUTOFF);
    const audioParam = resolveGs1PatchOverrides({ parameters: { filterCutoff: 700 } });
    expect(audioParam.ok).toBe(true);
    if (audioParam.ok) expect(audioParam.overrides.parameters[0].id).toBe(Param.FILTER_CUTOFF);
    const missing = resolveGs1PatchOverrides({ parameters: { FILTER_CUTOF: 700 } });
    expect(missing.ok).toBe(false);
    if (!missing.ok) {
      expect(missing.problem).toMatch(/not a GS-1 parameter/);
      expect(missing.problem).toMatch(/FILTER_CUTOFF/);
    }
    const nonFinite = resolveGs1PatchOverrides({ parameters: { FILTER_CUTOFF: "700" } });
    expect(nonFinite.ok).toBe(false);
  });
  it("accepts a value PARAM_SPECS would reject, because the engine serves a wider range", () => {
    const spec = PARAM_SPECS.find((row) => row.id === Param.OSC2_PITCH);
    expect(spec?.max).toBe(24);
    const phonk = resolveGs1PatchOverrides({ parameters: { OSC2_PITCH: 31 } });
    expect(phonk.ok).toBe(true);
    if (phonk.ok) expect(phonk.overrides.parameters[0].value).toBe(31);
  });
  it("names a modulation source by what the engine does with it, measured on the core", () => {
    const lowCutoff = { ...DEFAULT_PARAMS, [Param.FILTER_CUTOFF]: 200 };
    const route = (src: number) => [{ src, dst: 0, amount: 1, enabled: true }];
    const centroid = (buf: Float32Array) => fingerprintChannels([buf], SR).centroidHz;
    const velocityLike = (src: number) =>
      centroid(renderThroughCore(lowCutoff, route(src), 0.9)) / centroid(renderThroughCore(lowCutoff, route(src), 0.2));
    const resolved = resolveGs1PatchOverrides({ routes: [{ src: "velocity", dst: "cutoff", amount: 1 }] });
    expect(resolved.ok).toBe(true);
    if (!resolved.ok) return;
    const named = resolved.overrides.routes[0];
    console.log(
      `[gs1-param-writes] "velocity" -> src ${named.src}; measured brightness ratio src 3 = ${velocityLike(3).toFixed(3)}, src 4 = ${velocityLike(4).toFixed(3)}`
    );
    expect(named.src).toBe(3);
    expect(named.dst).toBe(0);
    expect(velocityLike(named.src), `src ${named.src} must behave like velocity`).toBeGreaterThan(1.2);
    expect(velocityLike(4), "the UI table's index for velocity is not a velocity source").toBeLessThan(1.1);
    const toVolume = resolveGs1PatchOverrides({ routes: [{ src: "env", dst: "volume", amount: 1 }] });
    expect(toVolume.ok).toBe(true);
    if (!toVolume.ok) return;
    expect(toVolume.overrides.routes[0]).toEqual({ index: 0, src: 1, dst: 2, amount: 1, enabled: true });
    const unrouted = rmsDb(renderThroughCore(lowCutoff));
    const enveloped = rmsDb(renderThroughCore(lowCutoff, route(1).map((row) => ({ ...row, dst: 2 }))));
    console.log(`[gs1-param-writes] "env" -> dst 2: RMS ${unrouted.toFixed(2)} dB -> ${enveloped.toFixed(2)} dB`);
    expect(enveloped - unrouted, "dst 2 must modulate the level").toBeGreaterThan(1);
  });
  it("writes a modulation row through the engine's own setModRoute", async () => {
    const { host } = await bootHost();
    const lane = resolveGs1Lane("chords", "warm_pad", null, ACID_SHARE_CODE, { routes: [{ src: "velocity", dst: "cutoff", amount: 0.5 }] });
    expect(lane.kind).toBe("voice");
    if (lane.kind !== "voice") return;
    expect(gs1RouteReadings(lane.voice.routes)[0]).toEqual({ index: 0, source: "velocity", sourceIndex: 3, destination: "cutoff", destinationIndex: 0, amount: 0.5, enabled: true });
    applyGs1VoiceRoutes(host, lane.voice);
    const modRoutes = FakeAudioWorkletNode.lastMessageSeen.filter((message) => message.type === "modRoute");
    expect(modRoutes.length).toBe(8);
    expect(modRoutes[0]).toEqual({ type: "modRoute", index: 0, src: 3, dst: 0, amount: 0.5, enabled: true });
  });
});
describe("the other parameters do not move", () => {
  it("starts from the code itself, then moves exactly the overridden one", async () => {
    const decoded = decodeGs1PatchCode(ACID_SHARE_CODE);
    expect(decoded.ok).toBe(true);
    if (!decoded.ok) return;
    const { host, node } = await bootHost();
    applyGs1Voice(host, voiceFor());
    const beforeHost = hostParams(host);
    const beforeEngine = engineParams(node);
    expect(Object.keys(beforeHost).length).toBe(224);
    expect(Object.keys(beforeEngine).length).toBe(224);
    const notTheCode: number[] = [];
    for (const id of PARAM_IDS) {
      if (beforeHost[id] !== decoded.patch.params[id]) notTheCode.push(id);
      if (beforeEngine[id] !== decoded.patch.params[id]) notTheCode.push(-id);
    }
    expect(notTheCode).toEqual([]);
    applyGs1Voice(host, voiceFor({ parameters: { FILTER_CUTOFF: 700 } }));
    const afterHost = hostParams(host);
    const afterEngine = engineParams(node);
    const movedHost = movedIds(beforeHost, afterHost);
    const movedEngine = movedIds(beforeEngine, afterEngine);
    console.log(
      `[gs1-param-writes] all 224 compared: base matches the code, host-side moved ${JSON.stringify(movedHost)}, ` +
        `engine-side moved ${JSON.stringify(movedEngine)}`
    );
    expect(movedHost).toEqual([Param.FILTER_CUTOFF]);
    expect(movedEngine).toEqual([Param.FILTER_CUTOFF]);
  });
  it("keeps every parameter untouched when a lane has no overrides at all", async () => {
    const { host, node } = await bootHost();
    const decoded = decodeGs1PatchCode(ACID_SHARE_CODE);
    expect(decoded.ok).toBe(true);
    if (!decoded.ok) return;
    applyGs1Voice(host, voiceFor());
    const hostValues = hostParams(host);
    const engineValues = engineParams(node);
    const mismatches: number[] = [];
    for (const id of PARAM_IDS) {
      if (hostValues[id] !== decoded.patch.params[id]) mismatches.push(id);
      if (engineValues[id] !== decoded.patch.params[id]) mismatches.push(-id);
    }
    expect(mismatches).toEqual([]);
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
function renderThroughCore(
  params: Record<number, number>,
  routes: Array<{ src: number; dst: number; amount: number; enabled: boolean }> | null = null,
  velocity = 0.9
): Float32Array {
  const bytes = readFileSync(CORE_PATH);
  const ex = new WebAssembly.Instance(new WebAssembly.Module(bytes), {}).exports as unknown as CoreExports;
  ex.gs_init(SR, 16);
  for (const id of PARAM_IDS) ex.gs_set_param(id, params[id]);
  for (let slot = 0; slot < 8; slot += 1) {
    const route = routes?.[slot];
    ex.gs_set_mod_route(slot, route?.src ?? 0, route?.dst ?? 0, route?.amount ?? 0, route?.enabled ? 1 : 0);
  }
  ex.gs_all_notes_off();
  ex.gs_note_on(69, velocity);
  const blocks = 400;
  const out = new Float32Array(blocks * 128);
  for (let block = 0; block < blocks; block += 1) {
    ex.gs_process(128);
    out.set(new Float32Array(ex.memory.buffer, ex.gs_left_ptr(), 128), block * 128);
  }
  ex.gs_all_notes_off();
  return out;
}
function rmsDb(samples: Float32Array): number {
  let sum = 0;
  for (let index = 0; index < samples.length; index += 1) sum += samples[index] * samples[index];
  return 20 * Math.log10(Math.sqrt(sum / samples.length));
}
describe("the rendered audio changes", () => {
  it("a level, a pitch and a filter override each move a real core render", async () => {
    const { host, node } = await bootHost();
    applyGs1Voice(host, voiceFor());
    const base = renderThroughCore(engineParams(node));
    const levelHost = await bootHost();
    applyGs1Voice(levelHost.host, voiceFor({ parameters: { MASTER_VOLUME: 0.15 } }));
    const level = renderThroughCore(engineParams(levelHost.node));
    const pitchHost = await bootHost();
    applyGs1Voice(pitchHost.host, voiceFor({ parameters: { OSC1_PITCH: 12 } }));
    const pitch = renderThroughCore(engineParams(pitchHost.node));
    const filterHost = await bootHost();
    applyGs1Voice(filterHost.host, voiceFor({ parameters: { FILTER_TYPE: 1 } }));
    const filter = renderThroughCore(engineParams(filterHost.node));
    const basePrint = fingerprintChannels([base], SR);
    const levelDb = rmsDb(level);
    const baseDb = rmsDb(base);
    const pitchPrint = fingerprintChannels([pitch], SR);
    const filterPrint = fingerprintChannels([filter], SR);
    const pitchRatio = pitchPrint.centroidHz / basePrint.centroidHz;
    const filterRatio = filterPrint.centroidHz / basePrint.centroidHz;
    console.log(
      `[gs1-param-writes] MASTER_VOLUME 0.75 -> 0.15: RMS ${baseDb.toFixed(2)} dB -> ${levelDb.toFixed(2)} dB ` +
        `(${(levelDb - baseDb).toFixed(2)} dB); OSC1_PITCH -12 -> +12: centroid ${basePrint.centroidHz.toFixed(0)} -> ` +
        `${pitchPrint.centroidHz.toFixed(0)} Hz (x${pitchRatio.toFixed(2)}), distance ${fingerprintDistance(basePrint, pitchPrint).toFixed(2)} dB; ` +
        `FILTER_TYPE lp -> hp: centroid ${filterPrint.centroidHz.toFixed(0)} Hz (x${filterRatio.toFixed(2)}), ` +
        `distance ${fingerprintDistance(basePrint, filterPrint).toFixed(2)} dB`
    );
    expect(baseDb).toBeGreaterThan(-40);
    expect(rmsDb(pitch)).toBeGreaterThan(-40);
    expect(rmsDb(filter)).toBeGreaterThan(-40);
    const expectedDropDb = 20 * Math.log10(0.15 / 0.75);
    expect(Math.abs(levelDb - baseDb - expectedDropDb), "the level override's size").toBeLessThan(2);
    expect(pitchRatio, "the pitch override must move the spectrum up").toBeGreaterThan(1.5);
    expect(fingerprintDistance(basePrint, pitchPrint)).toBeGreaterThan(3);
    expect(filterRatio, "the filter override must change the spectrum").toBeGreaterThan(2);
    expect(fingerprintDistance(basePrint, filterPrint)).toBeGreaterThan(3);
  }, 60000);
});
function makePattern(): SequencerPattern {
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
  return { genre_id: "chicago-house", bpm: 120, swing: 0, scale: "C minor", totalSteps: steps, tracks: [track("chords", "Chords", "warm_pad", 60)] as SequencerPattern["tracks"] };
}
describe("apply_gs1_patch: the overrides are stored beside the code, and refused when unreadable", () => {
  const apply = TOOLS.find((tool) => tool.name === "apply_gs1_patch")!;
  const read = TOOLS.find((tool) => tool.name === "get_gs1_patch")!;
  function seeded(): { arrangementId: string; trackId: string } {
    const summary = createMcpArrangement({ genreId: "chicago-house" });
    return { arrangementId: summary.arrangementId, trackId: "chords" };
  }
  beforeEach(() => {
    clearMcpArrangements();
  });
  it("stores parameters and routes on the track the arrangement names", async () => {
    const { arrangementId, trackId } = seeded();
    const result = (await apply.handler({ arrangementId, trackId, patch: ACID_SHARE_CODE, parameters: { FILTER_CUTOFF: 700, osc2Pitch: 31 }, routes: [{ index: 0, src: "aftertouch", dst: "res", amount: 0.25 }] })) as {
      arrangementId: string;
      trackId: string;
      patch: { shareCode: string; parametersChanged: number; routes: number };
      overrides: { parameters: Array<{ name: string; value: number; display: string }> };
    };
    const stored = getMcpTrack(arrangementId, trackId)!;
    expect(stored.gs1Patch).toBe(ACID_SHARE_CODE);
    expect(stored.gs1PatchOverrides).toEqual({ parameters: { FILTER_CUTOFF: 700, osc2Pitch: 31 }, routes: [{ index: 0, src: "aftertouch", dst: "res", amount: 0.25 }] });
    expect(result.arrangementId).toBe(arrangementId);
    expect(result.trackId).toBe(trackId);
    expect(result.overrides.parameters.map((row) => [row.name, row.value])).toEqual([["OSC2_PITCH", 31], ["FILTER_CUTOFF", 700]]);
    expect(result.overrides.parameters.find((row) => row.name === "FILTER_CUTOFF")?.display).toBe("700 Hz");
  });
  it("refuses an unknown parameter, names the track, and stores nothing", async () => {
    const { arrangementId, trackId } = seeded();
    const response = (await apply.handler({ arrangementId, trackId, patch: ACID_SHARE_CODE, parameters: { FILTER_CUTOF: 700 } })) as { isError?: boolean };
    expect(response.isError).toBe(true);
    expect(JSON.stringify(response)).toContain("(chords)");
    expect(JSON.stringify(response)).toMatch(/not a GS-1 parameter/);
    expect(JSON.stringify(response)).toMatch(/FILTER_CUTOFF/);
    expect(getMcpTrack(arrangementId, trackId)!.gs1Patch).toBeUndefined();
    expect(getMcpTrack(arrangementId, trackId)!.gs1PatchOverrides).toBeUndefined();
  });
  it("clears the code and the overrides together, and clears one half on request", async () => {
    const { arrangementId, trackId } = seeded();
    await apply.handler({ arrangementId, trackId, patch: ACID_SHARE_CODE, parameters: { FILTER_CUTOFF: 700 } });
    expect(getMcpTrack(arrangementId, trackId)!.gs1PatchOverrides).toBeDefined();
    await apply.handler({ arrangementId, trackId, parameters: {} });
    expect(getMcpTrack(arrangementId, trackId)!.gs1Patch).toBe(ACID_SHARE_CODE);
    expect(getMcpTrack(arrangementId, trackId)!.gs1PatchOverrides).toBeUndefined();
    await apply.handler({ arrangementId, trackId, patch: null });
    expect(getMcpTrack(arrangementId, trackId)!.gs1Patch).toBeUndefined();
    expect(getMcpTrack(arrangementId, trackId)!.gs1PatchOverrides).toBeUndefined();
    const contradictory = (await apply.handler({ arrangementId, trackId, patch: null, parameters: { FILTER_CUTOFF: 700 } })) as { isError?: boolean };
    expect(contradictory.isError).toBe(true);
  });
  it("overrides the instrument table's patch when there is no share code", async () => {
    const { arrangementId, trackId } = seeded();
    const result = (await apply.handler({ arrangementId, trackId, parameters: { FILTER_CUTOFF: 500 } })) as { detail: string; patch: { shareCode: string | null } };
    const stored = getMcpTrack(arrangementId, trackId)!;
    expect(stored.gs1Patch).toBeUndefined();
    expect(stored.gs1PatchOverrides).toEqual({ parameters: { FILTER_CUTOFF: 500 } });
    expect(result.patch.shareCode).toBeNull();
    expect(result.detail).toMatch(/instrument table/);
  });
  it("get_gs1_patch says what the track plays, in named parameters", async () => {
    const { arrangementId, trackId } = seeded();
    await apply.handler({ arrangementId, trackId, patch: ACID_SHARE_CODE, parameters: { FILTER_CUTOFF: 700 }, routes: [{ src: "velocity", dst: "cutoff", amount: 0.5 }] });
    const report = (await read.handler({ arrangementId, trackId })) as {
      patch: { kind: string; shareCode: string | null; parametersChanged: number; parametersAtDefault: number };
      parameters: Array<{ id: number; name: string; label?: string; display: string; from: string; value: number }>;
      routes: Array<{ index: number; source: string; destination: string; amount: number }>;
      overrides: { parameters: Array<{ name: string }> } | null;
    };
    expect(report.patch.shareCode).toBe(ACID_SHARE_CODE);
    expect(report.patch.kind).toBe("its own share code");
    expect(report.parameters.length).toBeLessThan(224);
    expect(report.patch.parametersChanged).toBe(report.parameters.length);
    expect(report.patch.parametersChanged + report.patch.parametersAtDefault).toBe(224);
    const cutoff = report.parameters.find((row) => row.id === Param.FILTER_CUTOFF);
    expect(cutoff?.display).toBe("700 Hz");
    expect(cutoff?.from).toBe("override");
    expect(cutoff?.label).toBe("CUTOFF");
    expect(report.overrides?.parameters.map((row) => row.name)).toEqual(["FILTER_CUTOFF"]);
    expect(report.routes[0]).toEqual({ index: 0, source: "velocity", sourceIndex: 3, destination: "cutoff", destinationIndex: 0, amount: 0.5, enabled: true });
  });
  it("reads a share code the caller passes, and says plainly when a track is not GS-1", async () => {
    const direct = (await read.handler({ patch: ACID_SHARE_CODE })) as { patch: { kind: string; parametersChanged: number }; routes: unknown[]; };
    expect(direct.patch.kind).toBe("this share code");
    expect(direct.patch.parametersChanged).toBeGreaterThan(0);
    expect(direct.routes.length).toBe(4);
    const blank = createMcpArrangement({ blankKind: "synth" });
    const report = (await read.handler({ arrangementId: blank.arrangementId, trackId: blank.tracks[0]!.id })) as { voiced: boolean; detail: string; };
    expect(report.voiced).toBe(false);
    expect(report.detail).toMatch(/not voiced by GS-1/);
    const bad = (await read.handler({ patch: "gs1.1.!!!" })) as { isError?: boolean };
    expect(bad.isError).toBe(true);
  });
  it("validate_pattern reports an unreadable override naming the lane", () => {
    const pattern = makePattern();
    pattern.tracks[0].gs1PatchOverrides = { parameters: { NO_SUCH_PARAM: 1 } };
    const validation = validatePattern(pattern);
    expect(validation.ok).toBe(false);
    expect(
      validation.problems.some((problem) => problem.includes('track "chords"') && problem.includes("NO_SUCH_PARAM")),
      JSON.stringify(validation.problems)
    ).toBe(true);
    const kickish = makePattern();
    kickish.tracks = [{ ...kickish.tracks[0], track_id: "kick" as const }] as SequencerPattern["tracks"];
    kickish.tracks[0].gs1PatchOverrides = { parameters: { FILTER_CUTOFF: 700 } };
    const second = validatePattern(kickish);
    expect(second.problems.some((problem) => problem.includes("would never sound")), JSON.stringify(second.problems)).toBe(true);
  });
});
describe("the resolved voice carries the overrides, so no consumer can miss them", () => {
  it("hands note planning the same override layer the host was given", () => {
    const voice = voiceFor({ parameters: { FILTER_CUTOFF: 700 } });
    const planned = planGs1Notes({ role: "chords", instrument: "warm_pad", voice, notes: [{ note: 60, time: 0, duration: 0.25, velocity: 0.8 }], sampleRate: SR });
    expect(planned).not.toBeNull();
    expect(planned!.params).toBe(voice.params);
    expect(planned!.overrides).toBe(voice.overrides);
    expect(planned!.patchKey).not.toBe(ACID_SHARE_CODE);
    const plain = planGs1Notes({ role: "chords", instrument: "warm_pad", voice: voiceFor(), notes: [{ note: 60, time: 0, duration: 0.25, velocity: 0.8 }], sampleRate: SR });
    expect(plain!.patchKey).toBe(ACID_SHARE_CODE);
  });
  it("reports the effective values in a creator's terms", () => {
    const overrides = resolveGs1PatchOverrides({ parameters: { FILTER_CUTOFF: 700, MASTER_VOLUME: 0.2 } });
    expect(overrides.ok).toBe(true);
    if (!overrides.ok) return;
    const readings = gs1ParameterReadings({}, overrides.overrides, "share code", false);
    expect(readings.map((row) => [row.name, row.display])).toEqual([["MASTER_VOLUME", "20 %"], ["FILTER_CUTOFF", "700 Hz"]]);
  });
});
describe("what the artifact states is what the render uses", () => {
  const apply = TOOLS.find((tool) => tool.name === "apply_gs1_patch")!;
  it("carries a track's own patch through the compile into a real core render", async () => {
    clearMcpArrangements();
    const summary = createMcpArrangement({ genreId: "chicago-house" });
    const arrangementId = summary.arrangementId;
    await apply.handler({ arrangementId, trackId: "chords", patch: ACID_SHARE_CODE, parameters: { FILTER_TYPE: 1 } });
    const track = getMcpTrack(arrangementId, "chords")!;
    expect(track.gs1PatchOverrides).toEqual({ parameters: { FILTER_TYPE: 1 } });
    const arrangement = getMcpArrangement(arrangementId)!;
    const compiled = compileArrangementToPattern(arrangement, arrangement.notesByTrack);
    const lane = compiled.tracks.find((row) => row.track_id === "chords")!;
    expect(lane.gs1Patch).toBe(ACID_SHARE_CODE);
    expect(lane.gs1PatchOverrides).toEqual({ parameters: { FILTER_TYPE: 1 } });
    const stated = resolveGs1Lane(lane.track_id, lane.instrument, compiled.genre_id, lane.gs1Patch, lane.gs1PatchOverrides);
    const plain = resolveGs1Lane(lane.track_id, lane.instrument, compiled.genre_id, lane.gs1Patch, undefined);
    expect(stated.kind).toBe("voice");
    expect(plain.kind).toBe("voice");
    if (stated.kind !== "voice" || plain.kind !== "voice") return;
    const statedHost = await bootHost();
    applyGs1Voice(statedHost.host, stated.voice);
    const statedParams = engineParams(statedHost.node);
    const plainHost = await bootHost();
    applyGs1Voice(plainHost.host, plain.voice);
    const plainParams = engineParams(plainHost.node);
    expect(plainParams[Param.FILTER_TYPE]).toBe(0);
    expect(statedParams[Param.FILTER_TYPE]).toBe(1);
    expect(movedIds(plainParams, statedParams)).toEqual([Param.FILTER_TYPE]);
    const unstatedAudio = renderThroughCore(plainParams);
    const statedAudio = renderThroughCore(statedParams);
    const distance = fingerprintDistance(fingerprintChannels([unstatedAudio], SR), fingerprintChannels([statedAudio], SR));
    console.log(
      `[gs1-param-writes] track field { FILTER_TYPE: 1 } -> compiled lane -> AudioParam ${String(statedParams[Param.FILTER_TYPE])} -> ` +
        `render centroid ${fingerprintChannels([unstatedAudio], SR).centroidHz.toFixed(0)} -> ` +
        `${fingerprintChannels([statedAudio], SR).centroidHz.toFixed(0)} Hz, fingerprint distance ${distance.toFixed(2)} dB`
    );
    expect(rmsDb(statedAudio)).toBeGreaterThan(-40);
    expect(distance, "the field the artifact carries must move the audio").toBeGreaterThan(3);
  }, 60000);
});
describe("the seam resolves one answer for a lane and for its code", () => {
  it("agrees with the decoded code on every parameter the code sets, except the overridden one", () => {
    const lane = resolveGs1Lane("chords", "warm_pad", null, ACID_SHARE_CODE, { parameters: { FILTER_CUTOFF: 700 } });
    expect(lane.kind).toBe("voice");
    if (lane.kind !== "voice") return;
    const decoded = decodeGs1PatchCode(ACID_SHARE_CODE);
    expect(decoded.ok).toBe(true);
    if (!decoded.ok) return;
    const withOverride = new Map(
      gs1ParameterReadings(lane.voice.params, lane.voice.overrides, "share code", true).map((row) => [row.id, row.value])
    );
    for (const [id, value] of Object.entries(decoded.patch.params)) {
      if (Number(id) === Param.FILTER_CUTOFF) continue;
      expect(withOverride.get(Number(id)), `parameter ${id}`).toBe(value);
    }
    expect(withOverride.get(Param.FILTER_CUTOFF)).toBe(700);
  });
});
describe("the harness is the real adapter", () => {
  it("builds the processor the app ships", async () => {
    const { node } = await bootHost();
    expect(node.name).toBe(GS1_PROCESSOR_NAME);
    expect(GS1_DEFAULT_POLYPHONY).toBeGreaterThan(0);
    expect(Object.values(PARAM_NAMES).length).toBe(224);
  });
});
