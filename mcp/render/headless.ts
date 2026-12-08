import path from "node:path";
import { createRequire } from "node:module";
import os from "node:os";
import { readFileSync } from "node:fs";
import { createFrameProgress } from "./progress";
import * as sampleCache from "./sampleCache";
import type { SequencerPattern } from "../../src/types/genre";
import type { OfflineAudioLaneReport } from "../../src/audio/offlineAudioLanes";
import type { AudioLaneCatalogueRead, RenderAudioPayload, RenderOptions } from "./worker";
export const HEADLESS_PACKAGE = "node-web-audio-api";
export function headlessUnavailableMessage(reason: unknown): string {
  const detail = reason instanceof Error ? reason.message : String(reason);
  return (
    `headless rendering needs the optional package \`${HEADLESS_PACKAGE}\`, which is not installed here (${detail}). ` +
    `Install it with \`npm i -D ${HEADLESS_PACKAGE}\`, or render without \`headless\` and pay for Vite + Chromium. ` +
    `**No browser render was started instead** — see docs/HEADLESS_CORE_PLAN.md.`
  );
}
export interface HeadlessRenderContext { publicRoot: string; sampleRoot: string; }
export interface HeadlessAuditionContext extends HeadlessRenderContext { manifestText: string; }
export interface HeadlessNoteResolution {
  samplePath: string;
  ratio: number;
  rootKey?: number;
  group?: number;
  offBy?: number;
  oneShot?: boolean;
  notePolyphony?: number;
  switchState?: number;
  switchLabel?: string;
}
export function headlessNoteResolution(loaded: {
  samplePath: string;
  ratio: number;
  rootKey?: number;
  group?: number;
  offBy?: number;
  oneShot?: boolean;
  notePolyphony?: number;
  switchState?: number;
  switchLabel?: string;
}): HeadlessNoteResolution {
  return {
    samplePath: loaded.samplePath,
    ratio: loaded.ratio,
    ...(loaded.rootKey === undefined ? {} : { rootKey: loaded.rootKey }),
    ...(loaded.group === undefined ? {} : { group: loaded.group }),
    ...(loaded.offBy === undefined ? {} : { offBy: loaded.offBy }),
    ...(loaded.oneShot === undefined ? {} : { oneShot: loaded.oneShot }),
    ...(loaded.notePolyphony === undefined ? {} : { notePolyphony: loaded.notePolyphony }),
    ...(loaded.switchState === undefined ? {} : { switchState: loaded.switchState }),
    ...(loaded.switchLabel === undefined ? {} : { switchLabel: loaded.switchLabel }),
  };
}
export type HeadlessAuditionPayload =
  | { error: string }
  | { resolved: HeadlessNoteResolution; resolvedOnly: true }
  | { base64: string; durationSec: number; sampleRate: number; channels: number; truePeakDb: number; resolved: HeadlessNoteResolution; };
let hostInstalled = false;
let originalFetch: typeof globalThis.fetch | null = null;
export function loadHeadlessHost(publicRoot: string): unknown {
  let wa: any;
  try {
    wa = createRequire(import.meta.url)(HEADLESS_PACKAGE);
  } catch (error) {
    throw new Error(headlessUnavailableMessage(error));
  }
  if (hostInstalled) return wa;
  hostInstalled = true;
  (globalThis as unknown as { __grooveHostInstalls?: number }).__grooveHostInstalls =
    ((globalThis as unknown as { __grooveHostInstalls?: number }).__grooveHostInstalls ?? 0) + 1;
  const RealOfflineAudioContext = wa.OfflineAudioContext;
  function HostOfflineAudioContext(this: unknown, channels: number, frames: number, sampleRate: number) {
    const context = new RealOfflineAudioContext(channels, frames, sampleRate);
    const worklet = context.audioWorklet;
    const addModule = worklet.addModule.bind(worklet);
    worklet.addModule = (url: string) =>
      addModule(url.startsWith("/") ? path.join(publicRoot, url.slice(1)) : url);
    return context;
  }
  (globalThis as any).OfflineAudioContext = HostOfflineAudioContext;
  (globalThis as any).AudioWorkletNode = wa.AudioWorkletNode;
  (globalThis as any).AudioWorkletProcessor = wa.AudioWorkletProcessor;
  (globalThis as any).BaseAudioContext = wa.BaseAudioContext;
  originalFetch = originalFetch ?? globalThis.fetch;
  const delegate = originalFetch;
  (globalThis as any).fetch = async (url: unknown, init?: unknown) => {
    const target = String(url);
    if (target.startsWith("/")) {
      const bytes = readFileSync(path.join(publicRoot, target));
      return {
        ok: true,
        status: 200,
        arrayBuffer: async () => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength),
      };
    }
    return (delegate as any)(url, init);
  };
  return wa;
}
export async function renderPatternHeadless(
  pattern: SequencerPattern,
  options: RenderOptions & { chunks?: number; fromBar?: number; preRollSec?: number; windowBars?: number },
  catalogueRead: AudioLaneCatalogueRead,
  context: HeadlessRenderContext
): Promise<RenderAudioPayload> {
  loadHeadlessHost(context.publicRoot);
  const [wav, mp3, loudness, metrics, catalogue, graph] = await Promise.all([
    import("../../src/audio/WavExporter"),
    import("../../src/audio/Mp3Exporter"),
    import("../../src/test/helpers/loudness"),
    import("../../src/audio/analysisMetrics"),
    import("../../src/data/sampleCatalogue"),
    import("../../src/audio/browserSampleGraph"),
  ]);
  const { audioCatalogue, cacheWiring } = laneWiringFrom(context, catalogueRead, { catalogue });
  const bars = Math.max(1, Math.min(64, options.bars ?? 1));
  const progress = options.progress;
  const what = `${bars} bar(s) of ${pattern.genre_id ?? "a pattern"}`;
  progress?.reportOf(0, undefined, `starting the Node Web Audio host — ${what}`);
  const reportRenderedFrames = createFrameProgress(
    progress,
    (frames, total) => `rendering ${what}: ${Math.round((frames / total) * 100)}% (${frames} of ${total} frames rendered)`
  );
  let audioLanes: OfflineAudioLaneReport = { lanes: [], events: 0, problems: [] };
  let limiterKind = "fallback";
  let gs1PatchProblems: string[] = [];
  const renderProblems: string[] = [];
  const renderFramesEstimate = Math.ceil(((options.sampleRate ?? 44100) * bars * 4 * 60) / Math.max(20, Math.min(300, pattern.bpm ?? 120)));
  const spans = await import("./spanHosts");
  const autoChunks = options.chunks ?? spans.defaultChunksFor(Math.max(1, Math.round(Number((pattern as { totalSteps?: number }).totalSteps ?? 16) / 16)), os.cpus().length);
  const spanVerdict = autoChunks > 1 ? spans.spanSafety(pattern) : null;
  if (spanVerdict && !spanVerdict.ok && spanVerdict.reason) renderProblems.push(spanVerdict.reason);
  const spanOutcome =
    spanVerdict?.ok === true
      ? await (await import("./spanHosts"))
          .renderPatternInSpans(
            pattern,
            {
              ...options,
              chunks: autoChunks,
              ...(progress
                ? {
                    onSpanDone: (done: number, total: number) =>
                      progress.reportOf(Math.round((done / Math.max(1, total)) * renderFramesEstimate), renderFramesEstimate, `rendered ${done} of ${total} spans`),
                  }
                : {}),
            },
            catalogueRead,
            context
          )
          .then((outcome) => {
          audioLanes = outcome.audioLanes;
          limiterKind = outcome.limiterKind;
          gs1PatchProblems = outcome.gs1PatchProblems;
          renderProblems.push(...outcome.problems);
          return outcome;
        })
      : null;
  let spanTimeline: { preRollFrames: number; chunkEndFrame: number } | null = null;
  const renderArgs: Parameters<typeof wav.renderPatternOffline>[1] = {
    bars,
    ...(options.fromBar === undefined ? {} : { fromBar: options.fromBar }),
    ...(options.preRollSec === undefined ? {} : { preRollSec: options.preRollSec }),
    ...(options.windowBars === undefined ? {} : { windowBars: options.windowBars }),
    sampleDecoder: (context) => cacheWiring.decoderFor(context, graph.browserBytesDecoder(context)),
    fetchSfzBytes: cacheWiring.fetchSfzBytes,
    onAudioLanePreparation: (preparation) => {
      const message =
        `recordings ready: ${preparation.loaded} of ${preparation.total}` +
        (preparation.problems.length ? ` (${preparation.problems.length} could not be resolved)` : "");
      if (preparation.total > 0) {
        const reached = Math.round((preparation.loaded / preparation.total) * (renderFramesEstimate / 10));
        progress?.reportOf(reached, renderFramesEstimate, message);
      }
    },
    ...(options.stemTrackIdx === undefined ? {} : { stemTrackIdx: options.stemTrackIdx }),
    ...(options.sampleRate ? { sampleRate: options.sampleRate } : {}),
    ...(options.channels ? { channels: options.channels } : {}),
    ...(Number.isFinite(options.loudnessTrimDb) ? { loudnessTrimDb: options.loudnessTrimDb } : {}),
    masterSettings: options.masterSettings,
    ...(options.masterSettings === undefined ? {} : { masterSettings: options.masterSettings }),
    audioLaneCatalogue: audioCatalogue,
    onAudioLanes: (report: OfflineAudioLaneReport) => {
      audioLanes = report;
    },
    onLimiterKind: (kind: string) => {
      limiterKind = kind;
    },
    onGs1PatchProblems: (problems: readonly string[]) => {
      gs1PatchProblems = [...problems];
    },
    onProblems: (problems: readonly string[]) => {
      renderProblems.push(...problems);
    },
    ...(catalogueRead.problem ? { audioLaneCatalogueProblem: catalogueRead.problem } : {}),
    ...(progress ? { onRenderProgress: reportRenderedFrames } : {}),
  };
  let buffer: AudioBuffer;
  if (spanOutcome) {
    buffer = spanOutcome.buffer;
  } else if (options.fromBar === undefined && options.preRollSec === undefined) {
    buffer = await wav.renderPatternOffline(pattern, renderArgs);
  } else {
    const chunk = await wav.renderPatternChunkOffline(pattern, renderArgs);
    buffer = chunk.buffer;
    spanTimeline = { preRollFrames: chunk.preRollFrames, chunkEndFrame: chunk.chunkEndFrame };
  }
  progress?.reportOf(buffer.length, buffer.length, "render finished; writing the file");
  const channels: Float32Array[] = [];
  for (let index = 0; index < buffer.numberOfChannels; index += 1) channels.push(buffer.getChannelData(index));
  const trackPeaksDb: Record<string, number> = {};
  if (options.trackPeaks === true) {
    for (let soloIndex = 0; soloIndex < pattern.tracks.length; soloIndex += 1) {
      const track = pattern.tracks[soloIndex]!;
      const solo = {
        ...(pattern as unknown as Record<string, unknown>),
        tracks: pattern.tracks.map((candidate, index) =>
          index === soloIndex
            ? candidate
            : {
                ...candidate,
                steps: candidate.steps.map(() => 0),
                velocity: undefined,
                ...(String(candidate.track_id).toLowerCase() === "audio" ? { sample: undefined } : {}),
              }
        ),
      };
      try {
        const soloBuffer = await wav.renderPatternOffline(solo as never, { bars, ...(audioCatalogue.length ? { audioLaneCatalogue: audioCatalogue } : {}) });
        const soloChannels: Float32Array[] = [];
        for (let index = 0; index < soloBuffer.numberOfChannels; index += 1) soloChannels.push(soloBuffer.getChannelData(index));
        trackPeaksDb[String(track.track_id)] = metrics.samplePeakDb(soloChannels);
      } catch {
        trackPeaksDb[String(track.track_id)] = Number.NEGATIVE_INFINITY;
      }
    }
  }
  if (options.format === "mp3") {
    progress?.reportOf(buffer.length, buffer.length, `encoding MP3 — ${Math.round(buffer.duration)}s of audio at ${options.bitrateKbps ?? 192} kbps`);
  }
  const base64 =
    options.format === "mp3"
      ? Buffer.from(await (await mp3.encodeAudioBufferToMp3(buffer, { bitrateKbps: options.bitrateKbps ?? 192 })).blob.arrayBuffer()).toString("base64")
      : Buffer.from(new Uint8Array(wav.encodeAudioBufferToWav(buffer))).toString("base64");
  return {
    base64,
    durationSec: buffer.duration,
    ...(spanTimeline ? { spanTimeline } : {}),
    ...sampleCache.sampleCacheStats(),
    sampleRate: buffer.sampleRate,
    channels: buffer.numberOfChannels,
    limiterKind,
    truePeakDb: loudness.truePeakDbChannels(channels),
    integratedLufs: loudness.measureLoudness(channels, buffer.sampleRate).integratedLufs,
    gs1PatchProblems,
    trackPeaksDb,
    audioLanes,
    problems: renderProblems,
  };
}
function offlineContextClass(): new (channels: number, frames: number, sampleRate: number) => OfflineAudioContext {
  const fromWindow =
    typeof window !== "undefined"
      ? ((window as unknown as { OfflineAudioContext?: unknown; webkitOfflineAudioContext?: unknown }).OfflineAudioContext ??
        (window as unknown as { webkitOfflineAudioContext?: unknown }).webkitOfflineAudioContext)
      : undefined;
  const resolved = fromWindow ?? (globalThis as unknown as { OfflineAudioContext?: unknown }).OfflineAudioContext;
  if (typeof resolved !== "function") throw new Error("OfflineAudioContext is not supported in this environment");
  return resolved as new (channels: number, frames: number, sampleRate: number) => OfflineAudioContext;
}
function laneWiringFrom(
  context: HeadlessRenderContext,
  catalogueRead: AudioLaneCatalogueRead,
  deps: { catalogue: typeof import("../../src/data/sampleCatalogue") }
) {
  const audioCatalogue = catalogueRead.text
    ? deps.catalogue.catalogueFromManifestText(catalogueRead.text, context.sampleRoot).assets
    : [];
  const cacheWiring = sampleCache.renderSampleCacheWiring();
  return { audioCatalogue, cacheWiring };
}
export async function validateArrangementHeadless(
  pattern: SequencerPattern,
  options: RenderOptions,
  catalogueRead: AudioLaneCatalogueRead,
  context: HeadlessRenderContext
): Promise<import("../../src/audio/WavExporter").ArrangementLaneReport> {
  loadHeadlessHost(context.publicRoot);
  const [wav, catalogue, graph] = await Promise.all([import("../../src/audio/WavExporter"), import("../../src/data/sampleCatalogue"), import("../../src/audio/browserSampleGraph")]);
  const { audioCatalogue, cacheWiring } = laneWiringFrom(context, catalogueRead, { catalogue });
  const bars = Math.max(1, Math.min(64, options.bars ?? 1));
  return wav.preparePatternAudioLanes(pattern, {
    bars,
    ...(audioCatalogue.length ? { audioLaneCatalogue: audioCatalogue } : {}),
    sampleDecoder: (ctx: BaseAudioContext) => cacheWiring.decoderFor(ctx, graph.browserBytesDecoder(ctx)),
    fetchSfzBytes: cacheWiring.fetchSfzBytes,
    ...(options.sampleRate === undefined ? {} : { sampleRate: options.sampleRate }),
    ...(options.channels === undefined ? {} : { channels: options.channels }),
  });
}
export async function renderInstrumentNoteHeadless(
  assetId: string,
  midi: number,
  options: RenderOptions & { seconds?: number; gainDb?: number; resolveOnly?: boolean },
  context: HeadlessAuditionContext
): Promise<HeadlessAuditionPayload> {
  loadHeadlessHost(context.publicRoot);
  const [catalogue, loaderModule, graph, loudness, exporter] = await Promise.all([
    import("../../src/data/sampleCatalogue"),
    import("../../src/audio/sampleLoader"),
    import("../../src/audio/browserSampleGraph"),
    import("../../src/test/helpers/loudness"),
    import("../../src/audio/WavExporter"),
  ]);
  const { assets } = catalogue.catalogueFromManifestText(context.manifestText, context.sampleRoot);
  const sampleRateValue = options.sampleRate ?? 44100;
  const seconds = Math.min(10, Math.max(0.1, options.seconds ?? 2));
  const frames = Math.ceil(sampleRateValue * seconds);
  const OfflineContext = offlineContextClass();
  const hostContext = new OfflineContext(1, frames, sampleRateValue);
  const cacheWiring = sampleCache.renderSampleCacheWiring();
  const loader = loaderModule.createSampleLoader(cacheWiring.decoderFor(hostContext, graph.browserBytesDecoder(hostContext)), assets, undefined, undefined, undefined, cacheWiring.fetchSfzBytes);
  let loaded: Awaited<ReturnType<typeof loader.loadNote>>;
  try {
    loaded = await loader.loadNote(assetId, midi);
  } catch (error) {
    return { error: error instanceof Error ? error.message : String(error) };
  }
  const resolved: HeadlessNoteResolution = headlessNoteResolution(loaded);
  if (options.resolveOnly === true) return { resolved, resolvedOnly: true };
  const source = hostContext.createBufferSource();
  source.buffer = loaded.buffer;
  source.playbackRate.value = loaded.ratio;
  const gain = hostContext.createGain();
  gain.gain.value = Math.pow(10, (options.gainDb ?? 0) / 20);
  source.connect(gain).connect(hostContext.destination);
  source.start(0);
  const buffer = await hostContext.startRendering();
  const channel = buffer.getChannelData(0);
  return {
    base64: Buffer.from(new Uint8Array(exporter.encodeAudioBufferToWav(buffer))).toString("base64"),
    durationSec: buffer.duration,
    sampleRate: buffer.sampleRate,
    channels: buffer.numberOfChannels,
    truePeakDb: loudness.truePeakDbChannels([channel]),
    resolved,
  };
}
