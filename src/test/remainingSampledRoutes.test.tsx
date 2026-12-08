import React from "react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, waitFor, act } from "@testing-library/react";
import "fake-indexeddb/auto";
import { IDBFactory as FakeIDBFactory } from "fake-indexeddb";
import { LanguageProvider } from "../i18n/LanguageContext";
import { GENRES_MAP } from "../data/genres";
import { catalogueFromManifestText } from "../data/sampleCatalogue";
import { appCatalogueRuntime } from "../data/sampleCatalogueRuntime";
import { forkGenre, saveCustomGenre } from "../features/customGenre/customGenreDb";
import { readFileSync } from "node:fs";
const { engineMock, AudioEngineCtor, engineInstances } = vi.hoisted(() => {
  const engineInstances: Record<string, unknown>[] = [];
  const engineMock = {
    onLoopWrap: undefined as ((t: number) => void) | undefined,
    setOnStep: vi.fn(),
    setOnPlay: vi.fn(),
    setOnStop: vi.fn(),
    setPattern: vi.fn(),
    setBpm: vi.fn(),
    getBpm: vi.fn(() => 120),
    setTotalSteps: vi.fn(),
    setLoudnessTrimDb: vi.fn(),
    setTrackState: vi.fn(),
    getTrackState: vi.fn(() => undefined),
    getTrackStates: vi.fn(() => []),
    applyAudioMutes: vi.fn(),
    prepareSampledLanes: vi.fn(() => ({ stoodDown: [], problems: [] })),
    play: vi.fn().mockResolvedValue(undefined),
    pause: vi.fn(),
    stop: vi.fn(),
    destroy: vi.fn(),
    getIsPlaying: vi.fn(() => false),
    getCurrentStep: vi.fn(() => 0),
    getStepDuration: vi.fn(() => 0.125),
    getMasterVolume: vi.fn(() => 0.8),
    setMasterVolume: vi.fn(),
    setSpatialMode: vi.fn(),
    setMetronome: vi.fn(),
    setCountIn: vi.fn(),
    setDrumKit: vi.fn(),
    setSwing: vi.fn(),
    setTimeSignature: vi.fn(),
    setResolution: vi.fn(),
    enableTrackAnalysers: vi.fn(),
    getStereoAnalysers: vi.fn(() => ({ left: null, right: null })),
    getTrackAnalyser: vi.fn(() => null),
    getLiveRecorder: vi.fn(() => ({ setOnQuantizedStep: vi.fn() })),
    audioContext: { currentTime: 0 } as unknown as BaseAudioContext,
    musicDestination: { connect: vi.fn() } as unknown as AudioNode,
  };
  const AudioEngineCtor = vi.fn(() => {
    engineInstances.push(engineMock);
    return engineMock;
  });
  return { engineMock, AudioEngineCtor, engineInstances };
});
vi.mock("../audio/AudioEngine", () => ({ AudioEngine: AudioEngineCtor }));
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
const CATALOGUE = catalogueFromManifestText(
  readFileSync("public/samples/manifest.json", "utf8"),
  "https://r2mirror.groove.wangda.today"
).assets;
const ASSET_IDS = new Set(CATALOGUE.map((asset) => asset.assetId));
beforeEach(() => {
  vi.clearAllMocks();
  globalThis.indexedDB = new FakeIDBFactory() as unknown as IDBFactory;
  localStorage.clear();
  localStorage.setItem("groove_language", "en");
  engineMock.onLoopWrap = undefined;
  engineInstances.length = 0;
  vi.spyOn(appCatalogueRuntime, "load").mockImplementation(async () => ({ assets: CATALOGUE, problems: [] }));
});
afterEach(() => {
  vi.clearAllMocks();
});
async function expectRecordedLanesStoodDown(
  where: string,
  planned: number
): Promise<void> {
  expect(
    engineMock.prepareSampledLanes,
    `${where}: the engine was never told which lanes are recordings, so a mapped lane keeps its built-in synthesiser`
  ).toHaveBeenCalled();
  if (planned === 0) return;
  await waitFor(
    () =>
      expect(
        scheduleSamplerStepsMock,
        `${where}: the lane was stood down from the synthesiser and nothing scheduled it from its samples, so it plays nothing at all`
      ).toHaveBeenCalled(),
    { timeout: 10000 }
  );
}
async function clickAfterEffects(name: RegExp | string): Promise<void> {
  await settle();
  await clickElement(await screen.findByRole("button", { name }));
}
async function clickFirstAfterEffects(name: RegExp | string): Promise<void> {
  await settle();
  const [first] = await screen.findAllByRole("button", { name });
  await clickElement(first!);
}
async function settle(): Promise<void> {
  await act(async () => {
    await Promise.resolve();
  });
}
async function clickElement(element: HTMLElement): Promise<void> {
  await act(async () => {
    fireEvent.click(element);
    await Promise.resolve();
  });
}
function scheduledAssetIds(): Set<string> {
  const ids = new Set<string>();
  for (const event of scheduleSamplerStepsMock.mock.calls.at(-1)?.[0] ?? []) {
    ids.add((event as { assetId: string }).assetId);
  }
  return ids;
}
function lastPattern(): { tracks?: unknown[] } | undefined {
  return engineMock.setPattern.mock.calls.at(-1)?.[0] as { tracks?: unknown[] } | undefined;
}
async function plannedEventCount(pattern: unknown): Promise<number> {
  const { sampledAssetForLane } = await import("../data/sampledInstruments");
  const { planSamplerSteps } = await import("../audio/samplerSteps");
  const lanes = ((pattern as { tracks?: unknown[] })?.tracks ?? [])
    .filter((track) => sampledAssetForLane(track as never) !== undefined)
    .map((track, index) => ({ sourceTrackId: `lane-${index}`, lane: track as never }));
  return planSamplerSteps(lanes as never).length;
}
describe("CustomGenreMakerView · the preview of a forked jazz style sounds its recordings", () => {
  it("⭐ stands the synthesiser down AND schedules the lane from its samples when Play is pressed", async () => {
    await saveCustomGenre(forkGenre(JAZZ));
    const { CustomGenreMakerView } = await import("../views/CustomGenreMakerView");
    render(
      <LanguageProvider>
        <CustomGenreMakerView onOpenStudio={vi.fn()} onSelectGenre={vi.fn()} />
      </LanguageProvider>
    );
    await clickAfterEffects(/试听律动|Audition Pattern/i);
    await waitFor(() => expect(engineMock.play).toHaveBeenCalled(), { timeout: 10000 });
    const planned = await plannedEventCount(lastPattern());
    expect(planned, "a forked jazz style must have notes to place").toBeGreaterThan(0);
    await expectRecordedLanesStoodDown("the custom-genre preview", planned);
    const ids = scheduledAssetIds();
    expect(ids.size).toBeGreaterThan(0);
    for (const id of ids) expect(ASSET_IDS.has(id), `${id} must be an asset the shipped manifest carries`).toBe(true);
  }, 30000);
});
describe("ChallengeView · the ear-training round plays the genre it is asking about", () => {
  it("⭐ stands the synthesiser down AND schedules the lane from its samples on Start Listening", async () => {
    const { ChallengeView } = await import("../views/ChallengeView");
    render(
      <LanguageProvider>
        <ChallengeView onSelectGenre={vi.fn()} onOpenStudio={vi.fn()} />
      </LanguageProvider>
    );
    await clickAfterEffects(/点击开始听辨|Start Listening/i);
    await waitFor(() => expect(engineMock.play).toHaveBeenCalled(), { timeout: 10000 });
    const planned = await plannedEventCount(lastPattern());
    await expectRecordedLanesStoodDown("the challenge round", planned);
    if (planned > 0) {
      expect(scheduledAssetIds().size, "the plan named the recordings it placed").toBeGreaterThan(0);
    } else {
      expect(scheduleSamplerStepsMock, "a mapped lane with no notes must place nothing").not.toHaveBeenCalled();
    }
  }, 30000);
  it("⭐ re-plans after a pause, so the second half of the round is not silent", async () => {
    const { ChallengeView } = await import("../views/ChallengeView");
    render(
      <LanguageProvider>
        <ChallengeView onSelectGenre={vi.fn()} onOpenStudio={vi.fn()} />
      </LanguageProvider>
    );
    await clickAfterEffects(/点击开始听辨|Start Listening/i);
    await waitFor(() => expect(engineMock.play).toHaveBeenCalled(), { timeout: 10000 });
    await waitFor(() => expect(engineMock.prepareSampledLanes).toHaveBeenCalled(), { timeout: 10000 });
    const planned = await plannedEventCount(lastPattern());
    if (planned === 0) return;
    await waitFor(() => expect(scheduleSamplerStepsMock).toHaveBeenCalled(), { timeout: 10000 });
    const afterStart = scheduleSamplerStepsMock.mock.calls.length;
    expect(afterStart, "the first pass placed a voice before the pause is judged").toBeGreaterThan(0);
    await clickAfterEffects(/暂停|Pause/i);
    expect(engineMock.pause, "the Pause button reaches the engine's own pause").toHaveBeenCalled();
    await clickAfterEffects(/^▶?\s*(播放|Play)$/i);
    await waitFor(
      () =>
        expect(scheduleSamplerStepsMock.mock.calls.length, "a resume must re-plan the recorded lanes, or the rest of the round is silent").toBeGreaterThan(afterStart),
      { timeout: 10000 }
    );
  }, 30000);
});
describe("CompareView · the A/B audition sounds the recordings it is comparing", () => {
  it("⭐ stands the synthesiser down AND schedules the lane from its samples", async () => {
    const { CompareView } = await import("../views/CompareView");
    const pair = [GENRES_MAP["chicago-house"], GENRES_MAP["bebop"]].filter(Boolean);
    render(
      <LanguageProvider>
        <CompareView initialGenres={pair} onSelectGenre={vi.fn()} onOpenStudio={vi.fn()} />
      </LanguageProvider>
    );
    await clickFirstAfterEffects(/仅鼓组|Drums Only/i);
    await waitFor(() => expect(engineMock.play).toHaveBeenCalled(), { timeout: 10000 });
    const planned = await plannedEventCount(lastPattern());
    await expectRecordedLanesStoodDown("the A/B audition", planned);
  }, 30000);
});
describe("HardwareConsoleView · a mixing desk plays no lanes, so it cannot play the wrong one", () => {
  it("⭐ never sets a pattern, never stands a lane down and never schedules a sampler step", async () => {
    const { HardwareConsoleView } = await import("../views/HardwareConsoleView");
    render(
      <LanguageProvider>
        <HardwareConsoleView selectedGenre={JAZZ} onOpenStudio={vi.fn()} />
      </LanguageProvider>
    );
    await settle();
    await clickElement(await screen.findByTestId("console-transport-toggle", undefined, { timeout: 10000 }));
    for (const engine of engineInstances) {
      expect(
        (engine as { setPattern: ReturnType<typeof vi.fn> }).setPattern,
        "the console route chose a pattern for its engine — the pattern belongs to the studio's lifecycle, and a route that owns one now owns its recorded lanes too"
      ).not.toHaveBeenCalled();
    }
    expect(engineMock.prepareSampledLanes, "a desk with no pattern has no lane to stand down").not.toHaveBeenCalled();
    expect(scheduleSamplerStepsMock, "a desk with no pattern has no sampler step to place").not.toHaveBeenCalled();
  }, 30000);
});
