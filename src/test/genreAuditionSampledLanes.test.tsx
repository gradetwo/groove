import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { renderHook, act } from "@testing-library/react";
import { GENRES_MAP } from "../data/genres";
const { engineMock, AudioEngineCtor } = vi.hoisted(() => {
  const engineMock = {
    onLoopWrap: undefined as ((t: number) => void) | undefined,
    setOnStep: vi.fn(),
    setMetronome: vi.fn(),
    getMetronome: vi.fn(() => false),
    setPattern: vi.fn(),
    setBpm: vi.fn(),
    getBpm: vi.fn(() => 120),
    stop: vi.fn(),
    play: vi.fn().mockResolvedValue(undefined),
    scrubTo: vi.fn(),
    getIsPlaying: vi.fn(() => true),
    getCurrentStep: vi.fn(() => 0),
    getStepDuration: vi.fn(() => 0.125),
    setMasterVolume: vi.fn(),
    destroy: vi.fn(),
    prepareSampledLanes: vi.fn(() => ({ stoodDown: [], problems: [] })),
    getTrackState: vi.fn(() => undefined),
    getTrackStates: vi.fn(() => []),
    audioContext: { currentTime: 0 } as unknown as BaseAudioContext,
    musicDestination: { connect: vi.fn() } as unknown as AudioNode,
  };
  return { engineMock, AudioEngineCtor: vi.fn(() => engineMock) };
});
vi.mock("../audio/AudioEngine", () => ({ AudioEngine: AudioEngineCtor }));
vi.mock("../audio/VinylScrub", () => ({
  createVinylScrub: () => ({ applyBpm: vi.fn(), dispose: vi.fn(), scrubTo: vi.fn() }),
}));
const { scheduleSamplerStepsMock } = vi.hoisted(() => {
  const scheduleSamplerStepsMock = vi.fn();
  scheduleSamplerStepsMock.mockImplementation(async () => ({
    started: 1,
    voices: [{ stop: () => undefined }],
    problems: [] as string[],
    legato: { carried: 0, refused: [], started: 0 },
  }));
  return { scheduleSamplerStepsMock };
});
vi.mock("../audio/samplerSteps", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../audio/samplerSteps")>();
  return { ...actual, scheduleSamplerSteps: scheduleSamplerStepsMock };
});
const JAZZ = GENRES_MAP["bebop"] ?? GENRES_MAP["traditional-jazz"] ?? Object.values(GENRES_MAP)[0];
beforeEach(() => {
  vi.clearAllMocks();
  engineMock.onLoopWrap = undefined;
});
afterEach(() => {
  vi.clearAllMocks();
});
describe("a genre audition asks the catalogue for its recorded lanes", () => {
  it("resolves a palette-carrying lane to a concrete asset, so an address exists to request", async () => {
    const { sampledAssetForLane } = await import("../data/sampledInstruments");
    const { catalogueFromManifestText, findSampleAsset } = await import("../data/sampleCatalogue");
    const { readFileSync } = await import("node:fs");
    const { assets } = catalogueFromManifestText(
      readFileSync("public/samples/manifest.json", "utf8"),
      "https://r2mirror.groove.wangda.today"
    );
    const lead = JAZZ.sequencer_pattern.tracks.find((track) => track.track_id === "lead");
    const bass = JAZZ.sequencer_pattern.tracks.find((track) => track.track_id === "bass");
    expect(lead?.instrument, `a mapped instrument on ${JAZZ.id}'s lead lane`).toMatch(
      /sax|trumpet|guitar|harmonica|vibraphone|piano|brass/
    );
    expect(bass?.instrument, `a mapped instrument on ${JAZZ.id}'s bass lane`).toMatch(/bass|upright/);
    for (const lane of [lead, bass]) {
      const assetId = sampledAssetForLane(lane);
      expect(assetId, `${lane?.instrument} must have a palette row`).toBeTruthy();
      const asset = findSampleAsset(assetId!, assets);
      expect(asset, `${assetId} must be in the shipped manifest`).not.toBeNull();
      expect(asset!.sfz?.url).toMatch(/\.sfz($|\?)/);
      expect(asset!.sfz?.fallbackUrl).toContain("r2mirror.groove.wangda.today");
    }
  });
  it("keeps the names recorded as synthesisers on a synth, because their row's absence is the decision", async () => {
    const { sampledInstrumentFor, SAMPLED_INSTRUMENT_SYNTHS } = await import("../data/sampledInstruments");
    const { ALL_GENRES } = await import("../data/genres");
    const synthNames = new Set(SAMPLED_INSTRUMENT_SYNTHS);
    let checked = 0;
    for (const genre of ALL_GENRES) {
      for (const track of genre.sequencer_pattern.tracks) {
        if (!synthNames.has(track.instrument)) continue;
        checked += 1;
        expect(
          sampledInstrumentFor(track.instrument),
          `${track.instrument} is a synthesiser by definition and must have no palette row`
        ).toBeUndefined();
      }
    }
    expect(checked, "the genre data really does carry synthesiser-by-definition names").toBeGreaterThan(0);
    for (const name of synthNames) {
      expect(sampledInstrumentFor(name), `${name} appears in both lists`).toBeUndefined();
    }
  });
  it("reports, rather than silently emptying, when the catalogue serves none of its lanes", async () => {
    const { sampledInstrumentProblems, reportSampledLaneProblems } = await import("../audio/sampledLanes");
    const problems = sampledInstrumentProblems(JAZZ.sequencer_pattern, []);
    expect(problems.length).toBeGreaterThan(0);
    const reported = reportSampledLaneProblems(problems, () => undefined);
    expect(reported[0]).toContain("[sampled-instrument]");
    expect(reported.join(" ")).toMatch(/VITE_SAMPLE_ROOT|mirror/);
  });
  it("⭐ stands the synthesiser down AND schedules the lane from its samples", async () => {
    const { useGenreAudition } = await import("../hooks/useGenreAudition");
    const { result } = renderHook(() => useGenreAudition());
    await act(async () => {
      await result.current.toggleAudition(JAZZ);
    });
    expect(engineMock.prepareSampledLanes, "the audition's engine was never told which lanes are recordings").toHaveBeenCalled();
    expect(scheduleSamplerStepsMock, "the lane was stood down from the synthesiser and nothing scheduled it from its samples, so it plays nothing at all").toHaveBeenCalled();
  });
  it("⭐ re-plans on every loop wrap, or the lane dies on the second pass", async () => {
    const { useGenreAudition } = await import("../hooks/useGenreAudition");
    const { result } = renderHook(() => useGenreAudition());
    await act(async () => {
      await result.current.toggleAudition(JAZZ);
    });
    expect(engineMock.onLoopWrap, "the controller installs a wrap handler on the engine").toBeTypeOf("function");
    const passesAfterFirst = scheduleSamplerStepsMock.mock.calls.length;
    await act(async () => {
      engineMock.onLoopWrap?.(12.5);
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(scheduleSamplerStepsMock.mock.calls.length, "a loop wrap must re-plan the pass, or the sampler sounds once while the engine's own lanes keep looping").toBeGreaterThan(passesAfterFirst);
  });
});
