import { describe, it, expect } from "vitest";
import { FakeNode, FakeOfflineAudioContext, FakeOscillatorNode, installFakeOfflineAudioContext } from "./helpers/fakeAudio";
import { PERCUSSION_MODEL_IDS, synthesizeHiHat, synthesizeKick, synthesizePercussion, synthesizeSnare } from "../audio/DrumKitModels";
import { KICK_PRESETS, synthesizeAnatomyKickVoice } from "../audio/AnatomyKickEngine";
import { DEFAULT_SYNTH_PRESETS, playPolySynthNote } from "../audio/PolySynth";
function firstFrequency(osc: FakeOscillatorNode): number {
  const event = osc.frequency.events.find((e) => typeof e.value === "number");
  return event ? (event.value as number) : osc.frequency.value;
}
function crowdedNodes(ctx: FakeOfflineAudioContext): Array<{ incoming: number; distinct: number; freqs: number[] }> {
  const nodes = [...ctx.createdGains, ...ctx.createdFilters, ...ctx.createdOscillators, ...ctx.createdBufferSources] as FakeNode[];
  const freshOscillators = (node: FakeNode, seen = new Set<FakeNode>()): FakeOscillatorNode[] => {
    if (seen.has(node)) return [];
    seen.add(node);
    if (node instanceof FakeOscillatorNode) return [node];
    if (node.incoming.length !== 1) return [];
    return freshOscillators(node.incoming[0], seen);
  };
  const seen = new Set<FakeNode>();
  const violations: Array<{ incoming: number; distinct: number; freqs: number[] }> = [];
  for (const node of nodes) {
    if (seen.has(node)) continue;
    seen.add(node);
    if (node.incoming.length < 2) continue;
    const oscs = node.incoming.flatMap((src) => freshOscillators(src));
    if (oscs.length < 3) continue;
    const freqs = oscs.map(firstFrequency);
    const distinct = new Set(freqs.map((f) => f.toFixed(4))).size;
    if (distinct >= 2) violations.push({ incoming: oscs.length, distinct, freqs });
  }
  return violations;
}
describe("no voice sums three or more differently-tuned oscillators into one node", () => {
  const restore = installFakeOfflineAudioContext();
  const voilationsFor = (build: (ctx: BaseAudioContext, dest: AudioNode, buf: AudioBuffer) => unknown, label: string) => {
    const ctx = new FakeOfflineAudioContext(2, 4096, 44100);
    const dest = ctx.createGain() as unknown as AudioNode;
    const buffer = ctx.createBuffer(1, 88200, 44100) as unknown as AudioBuffer;
    build(ctx as unknown as BaseAudioContext, dest, buffer);
    const violations = crowdedNodes(ctx);
    return violations.map((v) => `${label}: ${v.incoming} oscillators, ${v.distinct} distinct freqs`);
  };
  const KITS = ["808", "909", "acoustic", "cyber"] as const;
  const cases: Array<[string, (ctx: BaseAudioContext, dest: AudioNode, buf: AudioBuffer) => unknown]> = [
    ...KITS.map(
      (kit): [string, (c: BaseAudioContext, d: AudioNode, b: AudioBuffer) => unknown] => [
        `kick ${kit}`,
        (c, d, b) => synthesizeKick(c, d, 0, 1, 0, kit, b, 7),
      ]
    ),
    ...KITS.map(
      (kit): [string, (c: BaseAudioContext, d: AudioNode, b: AudioBuffer) => unknown] => [
        `snare ${kit}`,
        (c, d, b) => synthesizeSnare(c, d, 0, 1, 0, kit, b, 7),
      ]
    ),
    ...KITS.flatMap(
      (kit): Array<[string, (c: BaseAudioContext, d: AudioNode, b: AudioBuffer) => unknown]> => [
        [`hihat ${kit} closed`, (c, d, b) => synthesizeHiHat(c, d, 0, 1, 0, kit, 1, 0.125, 0.8, b, 7)],
        [`hihat ${kit} open`, (c, d, b) => synthesizeHiHat(c, d, 0, 1, 0, kit, 2, 0.125, 0.8, b, 7)],
      ]
    ),
    ...PERCUSSION_MODEL_IDS.map(
      (id): [string, (c: BaseAudioContext, d: AudioNode, b: AudioBuffer) => unknown] => [
        `percussion ${id}`,
        (c, d, b) => synthesizePercussion(c, d, 0, 1, 0, "909", b, 7, id),
      ]
    ),
    ...KICK_PRESETS.map(
      (preset): [string, (c: BaseAudioContext, d: AudioNode, b: AudioBuffer) => unknown] => [
        `anatomy kick ${preset.id}`,
        (c, d) => synthesizeAnatomyKickVoice(c, d, 0, 1, preset.id, null, 7),
      ]
    ),
    ...Object.entries(DEFAULT_SYNTH_PRESETS).map(
      ([key, preset]): [string, (c: BaseAudioContext, d: AudioNode, b: AudioBuffer) => unknown] => [
        `preset ${key}`,
        (c, d) => playPolySynthNote(c, d, 57, 0, 0.4, 1, preset),
      ]
    ),
  ];
  for (const [label, build] of cases) {
    it(`${label} keeps every fan-in at two or fewer`, () => {
      const problems = voilationsFor(build, label);
      expect(problems, problems.join("\n")).toEqual([]);
    });
  }
  it("checks a voice for every published percussion model, kick preset and synth preset", () => {
    expect(PERCUSSION_MODEL_IDS.length).toBeGreaterThan(10);
    expect(KICK_PRESETS.length).toBeGreaterThan(1);
    expect(cases.length).toBeGreaterThan(30 + Object.keys(DEFAULT_SYNTH_PRESETS).length - 1);
  });
  it("would catch a three-oscillator fan-in if one appeared", () => {
    const ctx = new FakeOfflineAudioContext(1, 4096, 44100);
    const sum = ctx.createGain();
    for (const hz of [220, 262, 330]) {
      const osc = ctx.createOscillator();
      osc.frequency.setValueAtTime(hz, 0);
      osc.connect(sum);
    }
    const violations = crowdedNodes(ctx);
    expect(violations).toHaveLength(1);
    expect(violations[0].distinct).toBe(3);
  });
  restore();
});
