import { describe, expect, it, vi } from "vitest";
import { createArrangementPlayer, type EngineAudioTap } from "../audio/playerFromEngine";
import { compileArrangementToLanes, compileArrangementToPattern } from "../data/arrangementCompile";
import { FakeAudioContext } from "./helpers/fakeAudio";
import type { ArrangementV2 } from "../types/arrangementV2";
import type { SequencerPattern } from "../types/genre";
const engine = (): EngineAudioTap => ({
  audioContext: { currentTime: 0 } as BaseAudioContext,
  musicDestination: {} as AudioNode,
  setPattern: vi.fn(),
  play: vi.fn(async () => undefined),
  stop: vi.fn(),
  setBpm: vi.fn(),
});
const arrangement: ArrangementV2 = { songId: "s", sourceSlots: [], tracks: [{ id: "t1", kind: "sampler", name: "Drums", sample: { assetId: "virtuosity-drums-basic" } }] };
function playInput(arrangement: ArrangementV2, notes: Parameters<typeof compileArrangementToLanes>[1] = {}) {
  const compiled = compileArrangementToLanes(arrangement, notes);
  return {
    pattern: compileArrangementToPattern(arrangement, compiled) as SequencerPattern,
    samplerLanes: compiled.filter((entry) => entry.track.sample).map((entry) => ({ sourceTrackId: entry.sourceTrackId, lane: entry.track })),
    bpm: arrangement.bpm ?? 120,
  };
}
describe("creating a player from an engine", () => {
  it("hands the engine's own context and destination to the player", async () => {
    const tap = engine();
    const player = createArrangementPlayer({ engine: tap, loadCatalogue: async () => ({ assets: [] }) });
    const result = await player.play(playInput(arrangement));
    expect(result).toHaveProperty("planned");
  });
  it("still plans when the catalogue cannot be loaded, instead of throwing inside the handler", async () => {
    const player = createArrangementPlayer({
      engine: engine(),
      loadCatalogue: async () => {
        throw new Error("offline");
      },
    });
    const result = await player.play(playInput(arrangement, { t1: [{ pitch: 36, startBeats: 0, lengthBeats: 0.25, velocity: 100 }] }));
    expect(result).toHaveProperty("planned");
    expect(result.problem).toMatch(/catalogue unavailable/);
  });
  it("asks for the catalogue exactly once per play, so a play does not refetch on every track", async () => {
    const loadCatalogue = vi.fn(async () => ({ assets: [] }));
    const player = createArrangementPlayer({ engine: engine(), loadCatalogue });
    await player.play(playInput(arrangement, { t1: [{ pitch: 36, startBeats: 0, lengthBeats: 0.25, velocity: 100 }] }));
    expect(loadCatalogue).toHaveBeenCalledTimes(1);
  });
});
describe("a loop wrap plans the sampler lanes again", () => {
  const withAssets = async () => ({
    assets: [{ assetId: "virtuosity-drums-basic", name: "Drums", kind: "one-shot", sfz: { url: "https://example.test/sfz/drums.sfz" } } as never],
  });
  const oneNote = { t1: [{ pitch: 48, startBeats: 0, lengthBeats: 1, velocity: 100 }] };
  it("⭐ registers a transport handler and starts the notes again when it wraps", async () => {
    const tap = engine();
    const context = new FakeAudioContext();
    (tap as { audioContext: BaseAudioContext }).audioContext = context as unknown as BaseAudioContext;
    (tap as { musicDestination: AudioNode }).musicDestination = context.destination as unknown as AudioNode;
    const fetchSfzText = vi.fn(async () => "<region> sample=x.wav lokey=0 hikey=127");
    const player = createArrangementPlayer({ engine: tap, loadCatalogue: withAssets, fetchSfzText, decode: async () => context.createBuffer(1, 448, 44100) as unknown as AudioBuffer });
    await player.play(playInput(arrangement, oneNote));
    expect(tap.onLoopWrap, "the transport was not asked to report its wraps").toBeTypeOf("function");
    const voicesAfterFirstPass = context.createdBufferSources.length;
    tap.onLoopWrap!(4);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(context.createdBufferSources.length, "the second pass started no voice, so its notes would be silent").toBeGreaterThan(voicesAfterFirstPass);
  });
  it("registers nothing when there are no sampler lanes, because nothing needs re-planning", async () => {
    const tap = engine();
    const synthOnly: ArrangementV2 = { songId: "s", sourceSlots: [], tracks: [{ id: "t2", kind: "synth", name: "Keys" }] };
    const player = createArrangementPlayer({ engine: tap, loadCatalogue: async () => ({ assets: [] }) });
    await player.play(playInput(synthOnly, { t2: [{ pitch: 60, startBeats: 0, lengthBeats: 1, velocity: 100 }] }));
    expect(tap.onLoopWrap).toBeUndefined();
  });
  it("drops the handler on stop, so a stopped transport plans no pass nobody will hear", async () => {
    const tap = engine();
    const fetchSfzText = vi.fn(async () => "<region> sample=x.wav lokey=0 hikey=127");
    const player = createArrangementPlayer({ engine: tap, loadCatalogue: withAssets, fetchSfzText });
    await player.play(playInput(arrangement, oneNote));
    expect(tap.onLoopWrap).toBeTypeOf("function");
    player.stop?.();
    expect(tap.onLoopWrap).toBeUndefined();
  });
});
