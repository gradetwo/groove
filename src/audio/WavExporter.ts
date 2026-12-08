// Live/export parity: the exporter resolves timing and inserts exactly as the live engine does.
import { DrumPattern, Track } from "../types/genre";
import { captureRequested } from "../platform/probeHooks";
import { createZipArchive } from "../utils/zip";
import { DrumKitType, synthesizeKick, synthesizeSnare, synthesizeHiHat, synthesizePercussion, drumEnvelopeLevelAt, instrumentWantsPercussionVoice, type DrumVoiceEnvelope } from "./DrumKitModels";
import { playPolySynthNote, DEFAULT_SYNTH_PRESETS } from "./PolySynth";
import { resolveInstrumentPreset } from "./instrumentPresets";
import { TrackState, deriveTrackStates } from "./trackStates";
import { patternSeed, probabilityPasses, resolveRatchet, ratchetVelocityScale } from "./noteEvents";
import { polyVoiceVariation, variationSeedFrom } from "./noteVariation";
import { flattenSong } from "../data/songFlatten";
import type { Song } from "../types/song";
import { resolveKickDuckShape, scheduleKickDuck } from "./sidechain";
import { swingOffsetSeconds } from "./swing";
import { foldLoopTail, resolveRenderTailSec, tailFramesOf, RENDER_PREROLL_MAX_SEC } from "./renderTail";
import { ensureOfflineGs1Capability } from "./gs1/gs1OfflineCapability";
import { LOUDNESS_TRIM_MAX_DB, LOUDNESS_TRIM_MIN_DB, getGenreLoudnessTrimDb } from "../data/genreMix";
import { createSeededNoiseBuffer, noisePositionFor } from "./noise";
import { chordNotesForStep, chordVoiceGain, chordNoteDuration, soundingDuration, chordVoiceOnset } from "./chordVoicing";
import { resolveChordTreatment } from "../data/genreVoicing";
import { buildMasterGraph } from "./masterGraph";
import { statedMasterSettings } from "../data/masterSettings";
import { applyEffectsOverrides, normaliseEffectsOverrides } from "../data/effectsOverrides";
import { ensureInsertCompressorWorklet } from "./InsertCompressor";
import { stepTiming, type TempoPoint } from "../data/tempoMap";
import { limitBuffers, MASTER_LIMITER_INTERNAL_CEILING_DB, type MasterLimiterKind } from "./MasterLimiter";
import { ChannelStrip } from "./ChannelStripDsp";
import { resolveTrackInsertForGenre } from "../data/genreInsert";
import { resolveGroupBus } from "./trackBuses";
import { createGs1Host, type Gs1Host } from "./gs1/Gs1Host";
import { capPlanPolyphony, applyGs1Voice, isGs1RoutingEnabled, planGs1Notes, patchNeedsSample, resolveGs1Lane, type Gs1Voice } from "./gs1/gs1Tracks";
import { generateTextureSample } from "./gs1/textureSample";
import { applyGenreFxToGraph, resolveGenreFx } from "../data/genreFx";
import { scheduleOfflineAudioLanes, isAudioLane, prepareOfflineAudioLanes, type OfflineAudioLaneReport } from "./offlineAudioLanes";
import { sampledInstrumentProblems, sampledStandDownIndexes } from "./sampledLanes";
import { browserSampleDecoder } from "./browserSampleGraph";
import { createSampleLoader, type SampleDecoder } from "./sampleLoader";
import { createWaveLoopReader } from "./wavLoop";
import { createOfflineSamplerSink } from "./samplerLaneSink";
import { SAMPLE_CATALOGUE, type SampleAsset } from "../data/sampleCatalogue";
import { bufferHasAudio, type ChannelDataBuffer } from "./renderSilence";
import type { SequencerPattern } from "../types/genre";
import type { OfflineAudioLanePreparation } from "./offlineAudioLanes";
import type { SampleLoader } from "./sampleLoader";
interface RenderPhaseTimings {
  phases: Record<string, number>;
  meta?: Record<string, number | string>;
  lastFinishedAt?: number;
  onPhase?: (name: string, ms: number, totalMs: number) => void;
}
function renderTimingSink(): RenderPhaseTimings | null {
  const sink = (globalThis as unknown as { __grooveRenderTimings?: RenderPhaseTimings }).__grooveRenderTimings;
  return sink && typeof sink === "object" && sink.phases ? sink : null;
}
export interface RenderWavOptions {
  prepareOnly?: boolean;
  bpm?: number;
  swing?: number;
  bars?: number;
  fromBar?: number;
  windowBars?: number;
  preRollSec?: number;
  sampleRate?: number;
  channels?: 1 | 2;
  trackStates?: TrackState[];
  stemTrackIdx?: number;
  drumKit?: DrumKitType;
  loudnessTrimDb?: number;
  masterMakeupDb?: number;
  masterBusCompEnabled?: boolean;
  noteVariation?: boolean;
  seamlessLoop?: boolean;
  masterBusCompReleaseSec?: number;
  masterBusCompThresholdDb?: number;
  masterBusCompKneeDb?: number;
  masterBusCompRatio?: number;
  limiterCeilingDb?: number;
  limiterReleaseFastMs?: number;
  limiterReleaseSlowMs?: number;
  onLimiterKind?: (kind: MasterLimiterKind) => void;
  audioLaneCatalogue?: readonly SampleAsset[];
  audioLaneCatalogueProblem?: string;
  onAudioLanes?: (report: OfflineAudioLaneReport) => void;
  sampleDecoder?: (context: BaseAudioContext) => SampleDecoder;
  fetchSfzBytes?: (url: string) => Promise<string>;
  onAudioLanePreparation?: (preparation: { loaded: number; total: number; ready: boolean; empty: boolean; problems: string[]; }) => void;
  onRenderProgress?: (renderedFrames: number, totalFrames: number) => void;
  reverbSendHighpassHz?: number;
  bypassFxRack?: boolean;
  masterSettings?: unknown;
  effectsOverrides?: unknown;
  boundaryFadeMs?: number;
  boundaries?: readonly number[];
  directOut?: boolean;
  onGs1HostFailures?: (count: number) => void;
  onGs1PatchProblems?: (problems: readonly string[]) => void;
  onProblems?: (problems: readonly string[]) => void;
}
const GS1_HOST_LOAD_ATTEMPTS = 3;
const STEPS_PER_BAR = 16;
export interface ExportedWav {
  blob: Blob;
  filename: string;
  durationSec: number;
  limiterKind: MasterLimiterKind;
  gs1HostFailures: number;
  workletsUnavailable: boolean;
  gs1PatchProblems: string[];
  fromBar?: number;
  toBar?: number;
}
export interface ExportedStem {
  blob: Blob;
  filename: string;
  trackName: string;
  trackIdx: number;
  gs1HostFailures: number;
  gs1PatchProblems: string[];
  workletsUnavailable: boolean;
}
export function encodeAudioBufferToWav(buffer: AudioBuffer): ArrayBuffer {
  const numChannels = buffer.numberOfChannels;
  const sampleRate = buffer.sampleRate;
  const format = 1;
  const bitDepth = 16;
  const bytesPerSample = bitDepth / 8;
  const blockAlign = numChannels * bytesPerSample;
  const leftChannel = buffer.getChannelData(0);
  const rightChannel = numChannels > 1 ? buffer.getChannelData(1) : leftChannel;
  const numSamples = leftChannel.length;
  const dataSize = numSamples * blockAlign;
  const headerSize = 44;
  const totalSize = headerSize + dataSize;
  const arrayBuffer = new ArrayBuffer(totalSize);
  const view = new DataView(arrayBuffer);
  const writeString = (offset: number, str: string) => {
    for (let i = 0; i < str.length; i++) {
      view.setUint8(offset + i, str.charCodeAt(i));
    }
  };
  writeString(0, "RIFF");
  view.setUint32(4, 36 + dataSize, true);
  writeString(8, "WAVE");
  writeString(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, format, true);
  view.setUint16(22, numChannels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * blockAlign, true);
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, bitDepth, true);
  writeString(36, "data");
  view.setUint32(40, dataSize, true);
  const pcmView = new Int16Array(arrayBuffer, 44);
  let pcmIdx = 0;
  if (numChannels > 1) {
    for (let i = 0; i < numSamples; i++) {
      const sL = Math.max(-1, Math.min(1, leftChannel[i] || 0));
      pcmView[pcmIdx++] = sL < 0 ? sL * 0x8000 : sL * 0x7fff;
      const sR = Math.max(-1, Math.min(1, rightChannel[i] || 0));
      pcmView[pcmIdx++] = sR < 0 ? sR * 0x8000 : sR * 0x7fff;
    }
  } else {
    for (let i = 0; i < numSamples; i++) {
      const sL = Math.max(-1, Math.min(1, leftChannel[i] || 0));
      pcmView[pcmIdx++] = sL < 0 ? sL * 0x8000 : sL * 0x7fff;
    }
  }
  return arrayBuffer;
}
const MIDI_FREQ_LUT = Float64Array.from({ length: 128 }, (_, m) => 440 * Math.pow(2, (m - 69) / 12));
function midiToFreq(midiNote: number | null | undefined, fallback = 60): number {
  const note = midiNote !== undefined && midiNote !== null && midiNote > 0 ? midiNote : fallback;
  if (note >= 0 && note < 128 && (note | 0) === note) return MIDI_FREQ_LUT[note]!;
  return 440 * Math.pow(2, (note - 69) / 12);
}
export const RENDER_SILENCE_ATTEMPTS = 4;
export interface SilenceContext { expectSilence: boolean; reason?: string; }
export async function renderPatternOfflineGuarded<B extends ChannelDataBuffer>(
  renderOnce: () => Promise<B>,
  problems: string[] = [],
  attempts: number = RENDER_SILENCE_ATTEMPTS,
  getSilenceContext?: () => SilenceContext | null
): Promise<B> {
  return guardRenderAgainstSilence(
    renderOnce,
    (buffer) => bufferHasAudio(buffer),
    (buffer) => `${buffer?.length ?? 0} frames, ${buffer?.numberOfChannels ?? 0} channel(s)`,
    problems,
    attempts,
    getSilenceContext
  );
}
async function renderChunkGuarded(
  renderOnce: () => Promise<RenderedChunk>,
  problems: string[] = [],
  attempts: number = RENDER_SILENCE_ATTEMPTS,
  getSilenceContext?: () => SilenceContext | null
): Promise<RenderedChunk> {
  return guardRenderAgainstSilence(
    renderOnce,
    (chunk) => bufferHasAudio(chunk.buffer),
    (chunk) => `${chunk?.buffer.length ?? 0} frames, ${chunk?.buffer.numberOfChannels ?? 0} channel(s)`,
    problems,
    attempts,
    getSilenceContext
  );
}
async function guardRenderAgainstSilence<B>(
  renderOnce: () => Promise<B>,
  hasAudio: (buffer: B) => boolean,
  describe: (buffer: B | null) => string,
  problems: string[],
  attempts: number,
  getSilenceContext?: () => SilenceContext | null
): Promise<B> {
  const limit = Math.max(1, Math.floor(attempts));
  let buffer: B | null = null;
  for (let attempt = 1; attempt <= limit; attempt += 1) {
    buffer = await renderOnce();
    if (hasAudio(buffer)) return buffer;
    const verdict = getSilenceContext?.();
    if (verdict?.expectSilence) {
      problems.push(
        `the render is silent because it had no sound source: ${verdict.reason ?? "every lane was reported as not playable"}`
      );
      return buffer;
    }
    if (attempt < limit) {
      problems.push(
        `the audio host returned a silent render on attempt ${attempt} of ${limit} ` +
          `(correct length, no samples); retrying`
      );
    }
  }
  throw new Error(
    `the audio host returned a silent render ${limit} time(s) in a row ` +
      `(${describe(buffer)}, no samples above ` +
      `-120 dBFS) — refusing to present it as a successful render; see docs/HEADLESS_CORE_PLAN.md §6`
  );
}
export function offlineWorkletsAvailable(ctx: BaseAudioContext): boolean {
  const worklet = (ctx as BaseAudioContext & { audioWorklet?: AudioWorklet }).audioWorklet;
  return typeof worklet?.addModule === "function";
}
export const WORKLETS_UNAVAILABLE_PROBLEM =
  "the render ran without audio worklets: this context has no AudioWorklet, which a browser exposes only in a secure context (https, localhost or 127.0.0.1 — not a plain-HTTP LAN address), so the master limiter was a DynamicsCompressor with no true-peak ceiling or lookahead and GS-1 lanes were voiced by the native engine instead of the synth";
export interface RenderDiagnostics { limiterKind: MasterLimiterKind; gs1HostFailures: number; gs1PatchProblems: string[]; workletsUnavailable: boolean; }
export function captureRenderDiagnostics(
  options: RenderWavOptions,
  diag: RenderDiagnostics
): RenderWavOptions {
  return {
    ...options,
    onLimiterKind: (kind) => { diag.limiterKind = kind; options.onLimiterKind?.(kind); },
    onGs1HostFailures: (count) => { diag.gs1HostFailures = count; options.onGs1HostFailures?.(count); },
    onGs1PatchProblems: (problems) => { diag.gs1PatchProblems = [...problems]; options.onGs1PatchProblems?.(problems); },
    onProblems: (problems) => { diag.workletsUnavailable = problems.includes(WORKLETS_UNAVAILABLE_PROBLEM); options.onProblems?.(problems); },
  };
}
export interface RenderedChunk {
  buffer: AudioBuffer;
  fromBar: number;
  toBar: number;
  sampleRate: number;
  preRollFrames: number;
  barStartFrame: number;
  chunkEndFrame: number;
  tailSec: number;
  barStartSeconds: number;
  usedPreRoll: boolean;
}
export async function renderPatternOffline(
  pattern: DrumPattern,
  options: RenderWavOptions = {}
): Promise<AudioBuffer> {
  return (await renderPatternOfflineInternal(pattern, options, false)) as AudioBuffer;
}
export async function renderPatternChunkOffline(
  pattern: DrumPattern,
  options: RenderWavOptions = {}
): Promise<RenderedChunk> {
  return (await renderPatternOfflineInternal(pattern, options, true)) as RenderedChunk;
}
export async function prepareArrangementAudioLanes(input: {
  pattern: SequencerPattern;
  ctx: BaseAudioContext;
  catalogue: readonly SampleAsset[];
  bpm: number;
  tempoTrack?: readonly TempoPoint[];
  totalSteps: number;
  chunkWindow?: ChunkRenderWindow | null;
  scheduledSteps: number;
  timelineOffsetSec: number;
  silencedTrackIndexes: readonly number[];
  sampleDecoder?: (context: BaseAudioContext) => SampleDecoder;
  fetchSfzBytes?: (url: string) => Promise<string>;
  stemTrackIdx?: number;
}): Promise<{ loader: SampleLoader; preparation: OfflineAudioLanePreparation }> {
  const {
    pattern, ctx, catalogue, bpm, tempoTrack, totalSteps,
    chunkWindow, scheduledSteps, timelineOffsetSec, silencedTrackIndexes,
    sampleDecoder, fetchSfzBytes, stemTrackIdx,
  } = input;
  const loader = createSampleLoader(sampleDecoder ? sampleDecoder(ctx) : browserSampleDecoder(ctx), catalogue, undefined, undefined, createWaveLoopReader(), fetchSfzBytes);
  const preparation = await prepareOfflineAudioLanes({
    pattern,
    loader,
    catalogue: catalogue,
    bpm,
    ...(tempoTrack ? { tempoTrack } : {}),
    totalSteps,
    ...(chunkWindow
      ? { stepOffset: chunkWindow.fromStep, stepSpan: scheduledSteps, timeOffsetSec: timelineOffsetSec }
      : {}),
    ...(stemTrackIdx === undefined ? {} : { stemTrackIdx: stemTrackIdx }),
    silencedTrackIndexes,
  });
  return { loader, preparation };
}
async function renderPatternOfflineInternal(
  pattern: DrumPattern,
  options: RenderWavOptions = {},
  wantChunk: boolean
): Promise<AudioBuffer | RenderedChunk> {
  const problems: string[] = [];
  problems.push(...sampledInstrumentProblems(pattern, options.audioLaneCatalogue ?? SAMPLE_CATALOGUE));
  let verdict: SilenceContext | null = null;
  let workletsAvailable: boolean | null = null;
  try {
    if (wantChunk) {
      return await renderChunkGuarded(
        () =>
          renderPatternOfflineOnce(
            pattern,
            options,
            (v) => { verdict = v; },
            (available) => { workletsAvailable = available; }
          ) as Promise<RenderedChunk>,
        problems,
        RENDER_SILENCE_ATTEMPTS,
        () => verdict
      );
    }
    return (await renderPatternOfflineGuarded<ChannelDataBuffer>(
      () =>
        (renderPatternOfflineOnce(
          pattern,
          options,
          (v) => { verdict = v; },
          (available) => { workletsAvailable = available; }
        ) as Promise<RenderedChunk>).then((chunk) => chunk.buffer),
      problems,
      RENDER_SILENCE_ATTEMPTS,
      () => verdict
    )) as AudioBuffer;
  } finally {
    if (workletsAvailable === false) problems.unshift(WORKLETS_UNAVAILABLE_PROBLEM);
    if (problems.length > 0) options.onProblems?.(problems);
  }
}
import { computeRenderWindow, type ChunkRenderWindow, type RenderWindowInput } from "./renderWindow";
export { computeRenderWindow, type ChunkRenderWindow, type RenderWindowInput } from "./renderWindow";
export function resolveOfflineContextClass(): typeof OfflineAudioContext {
  const fromWindow =
    typeof window === "undefined"
      ? undefined
      : window.OfflineAudioContext ||
        (window as unknown as { webkitOfflineAudioContext?: typeof OfflineAudioContext }).webkitOfflineAudioContext;
  const resolved =
    fromWindow ?? (globalThis as unknown as { OfflineAudioContext?: typeof OfflineAudioContext }).OfflineAudioContext;
  if (!resolved) throw new Error("OfflineAudioContext is not supported in this environment");
  return resolved;
}
export async function preparePatternAudioLanes(
  pattern: DrumPattern,
  options: RenderWavOptions = {}
): Promise<ArrangementLaneReport> {
  const result = await renderPatternOfflineOnce(pattern, { ...options, prepareOnly: true });
  return result as ArrangementLaneReport;
}
export interface ArrangementLaneReport { prepareOnly: true; ready: boolean; empty: boolean; loaded: number; total: number; problems: string[]; }
async function renderPatternOfflineOnce(
  pattern: DrumPattern,
  options: RenderWavOptions = {},
  onSilenceContext?: (verdict: SilenceContext) => void,
  onWorkletsAvailable?: (available: boolean) => void
): Promise<RenderedChunk | ArrangementLaneReport> {
  const sampleRate = options.sampleRate || 44100;
  const bpm = Math.max(20, Math.min(300, options.bpm || pattern.bpm || 120));
  const bars = Math.max(1, Math.min(64, Math.floor(options.bars || 1)));
  const baseSwing = options.swing !== undefined
    ? (options.swing > 1 ? options.swing / 100 : options.swing)
    : (pattern.swing ? (pattern.swing > 1 ? pattern.swing / 100 : pattern.swing) : 0);
  const swing = Math.max(0, Math.min(0.75, baseSwing));
  const stepDur = 60 / bpm / 4;
  const patternTempo = (pattern as { tempoTrack?: TempoPoint[] }).tempoTrack ?? [];
  const tempoAware = patternTempo.length > 0;
  const stepTimeAt = (step: number): number => (timing ? timing.starts[step]! : step * stepDur);
  const stepLengthAt = (step: number): number => (timing ? timing.lengthAt(step) : stepDur);
  const patternSteps =
    (pattern as any).totalSteps && (pattern as any).totalSteps > 0
      ? (pattern as any).totalSteps
      : pattern.tracks[0]?.steps.length || 16;
  const totalSteps = patternSteps * bars;
  const tailGenreFx = resolveGenreFx(pattern.genre_id);
  const tailSec = resolveRenderTailSec(tailGenreFx, bpm);
  const timing = tempoAware
    ? stepTiming({ bpm, tempoTrack: patternTempo }, Math.max(totalSteps, (options.fromBar ? Math.floor(options.fromBar) * patternSteps : 0) + patternSteps * bars))
    : null;
  const totalDurationSec = (timing ? timing.total : totalSteps * stepDur) + tailSec;
  const chunkWindow = computeRenderWindow({
    fromBar: options.fromBar,
    ...(options.windowBars === undefined ? {} : { windowBars: options.windowBars }),
    bars,
    bpm,
    sampleRate,
    stepDur,
    stepsPerBar: STEPS_PER_BAR,
    tailSec,
    preRollSec: options.preRollSec,
    timing,
  });
  const contextDurationSec = chunkWindow ? chunkWindow.contextSeconds : totalDurationSec;
  const OfflineContextClass = resolveOfflineContextClass() as any;
  const lengthInSamples = Math.ceil(contextDurationSec * sampleRate);
  const scheduleFrom = chunkWindow ? chunkWindow.fromStep : 0;
  const scheduleTo = chunkWindow ? chunkWindow.toStep : totalSteps;
  const scheduledSteps = scheduleTo - scheduleFrom;
  const chunkLoopSec = chunkWindow
    ? timing
      ? timing.starts[chunkWindow.toStep]! - chunkWindow.barStartSeconds
      : scheduledSteps * stepDur
    : totalSteps * stepDur;
  const timelineOffsetSec = chunkWindow ? chunkWindow.barStartSeconds : 0;
  const channelCount = options.channels === 1 ? 1 : 2;
  const timings = renderTimingSink();
  const renderStartedAt = performance.now();
  let phaseStart = renderStartedAt;
  const mark = (name: string): void => {
    if (!timings) return;
    const now = performance.now();
    timings.phases[name] = (timings.phases[name] ?? 0) + (now - phaseStart);
    timings.onPhase?.(name, now - phaseStart, now - renderStartedAt);
    phaseStart = now;
  };
  const ctx = new OfflineContextClass(channelCount, lengthInSamples, sampleRate);
  mark("context:create");
  onWorkletsAvailable?.(offlineWorkletsAvailable(ctx as BaseAudioContext));
  const loudnessTrimDb = Math.max(
    LOUDNESS_TRIM_MIN_DB,
    Math.min(LOUDNESS_TRIM_MAX_DB, options.loudnessTrimDb !== undefined && Number.isFinite(options.loudnessTrimDb) ? options.loudnessTrimDb : getGenreLoudnessTrimDb(pattern.genre_id))
  );
  const master = statedMasterSettings(options.masterSettings);
  const graph = buildMasterGraph(ctx, {
    loudnessTrimDb,
    bypassFxRack: options.bypassFxRack,
    busCompDetector: "internal",
    limiterDetector: "internal",
    masterMakeupDb: options.masterMakeupDb ?? master.busComp?.makeupDb,
    masterBusCompEnabled: options.masterBusCompEnabled ?? master.busComp?.enabled,
    masterBusCompReleaseSec: options.masterBusCompReleaseSec ?? master.busComp?.releaseSec,
    masterBusCompThresholdDb: options.masterBusCompThresholdDb ?? master.busComp?.thresholdDb,
    masterBusCompKneeDb: options.masterBusCompKneeDb ?? master.busComp?.kneeDb,
    masterBusCompRatio: options.masterBusCompRatio ?? master.busComp?.ratio,
    limiterCeilingDb: options.limiterCeilingDb ?? master.limiter?.ceilingDb,
    limiterReleaseFastMs: options.limiterReleaseFastMs ?? master.limiter?.releaseFastMs,
    limiterReleaseSlowMs: options.limiterReleaseSlowMs ?? master.limiter?.releaseSlowMs,
  });
  if (tailGenreFx) applyGenreFxToGraph(graph, tailGenreFx, bpm);
  applyEffectsOverrides(graph, normaliseEffectsOverrides(options.effectsOverrides));
  if (typeof options.reverbSendHighpassHz === "number") {
    graph.reverb.setParams({ sendHighpassHz: options.reverbSendHighpassHz });
  }
  (globalThis as unknown as { __reverbHpfEffective?: number }).__reverbHpfEffective = graph.reverb.getParams().sendHighpassHz;
  mark("graph:master+genreFx");
  if (timings) {
    const p = graph.reverb.getParams();
    timings.meta = {
      reverbDecaySec: p.decaySec,
      reverbEnabled: String(p.enabled),
      reverbImpulseBuilds: graph.reverb.getImpulseBuildCount(),
      reverbImpulseFrames: graph.reverb.getImpulse()?.length ?? 0,
      sampleRate,
      channels: channelCount,
      lengthInSamples,
      totalSteps,
      bars,
      bpm,
    };
  }
  const ablation = (globalThis as unknown as { __grooveRenderAblation?: string }).__grooveRenderAblation;
  if (ablation === "reverb-convolution") graph.reverb.replaceImpulseWithSilence();
  if (timings) timings.meta = { ...(timings.meta ?? {}), ablation: ablation ?? "none" };
  const noiseBuf = createSeededNoiseBuffer(ctx, 2);
  mark("noise:seedBuffer");
  await ensureInsertCompressorWorklet(ctx);
  mark("insertCompressor:module");
  const mixerStates: TrackState[] = options.trackStates ?? deriveTrackStates(pattern);
  const trackStrips: Array<{ gain: GainNode; duckGain: GainNode; polarity: GainNode; pan: StereoPannerNode; insert: ChannelStrip; } | null> = [];
  const numTracks = pattern.tracks.length;
  const anySolo = mixerStates.some((s) => s.solo);
  const silenced = (state: TrackState): boolean => Boolean(state.mute) || (anySolo && !state.solo);
  const offlineCatalogue: readonly SampleAsset[] = options.audioLaneCatalogue ?? SAMPLE_CATALOGUE;
  const sampledLaneIndexes = sampledStandDownIndexes(pattern, offlineCatalogue);
  const stripNeeded: boolean[] = pattern.tracks.map((track: Track, idx: number) => {
    if (isAudioLane(track) || sampledLaneIndexes.has(idx)) return false;
    if (options.stemTrackIdx !== undefined && options.stemTrackIdx !== idx) return false;
    return Boolean(track.steps && track.steps.some((v) => (v || 0) > 0));
  });
  const clamp01 = (value: unknown): number =>
    Number.isFinite(value) ? Math.max(0, Math.min(1, value as number)) : 0;
  for (let t = 0; t < numTracks; t++) {
    if (!stripNeeded[t]) {
      trackStrips.push(null);
      continue;
    }
    const tState = mixerStates[t] || { mute: false, solo: false, volume: 0.8, pan: 0, sendA: 0, sendB: 0 };
    const tInsert = new ChannelStrip(ctx, pattern.tracks[t]?.insert ?? resolveTrackInsertForGenre(pattern.tracks[t]?.track_id, pattern.genre_id));
    const tDuckGain = ctx.createGain();
    tDuckGain.gain.setValueAtTime(1, 0);
    tInsert.output.connect(tDuckGain);
    const tDetectorTap = ctx.createGain();
    tDetectorTap.gain.setValueAtTime(silenced(tState) ? 0 : Math.max(0, Math.min(2, tState.volume)), 0);
    tInsert.output.connect(tDetectorTap);
    if (graph.duckDetectorInput) tDetectorTap.connect(graph.duckDetectorInput);
    const tGain = ctx.createGain();
    tGain.gain.setValueAtTime(Math.max(0, Math.min(2, tState.volume)), 0);
    tDuckGain.connect(tGain);
    const tPolarity = ctx.createGain();
    tPolarity.gain.setValueAtTime(tState.phaseInvert ? -1 : 1, 0);
    const tPan = ctx.createStereoPanner();
    tPan.pan.setValueAtTime(Math.max(-1, Math.min(1, tState.pan)), 0);
    tGain.connect(tPolarity);
    tPolarity.connect(tPan);
    const bus = resolveGroupBus(pattern.tracks[t]?.track_id, pattern.tracks[t]?.name);
    tPan.connect(bus === "drum" ? graph.drumBusInput : graph.musicBusInput);
    const sendA = ctx.createGain();
    sendA.gain.setValueAtTime(0, 0);
    sendA.gain.setTargetAtTime(silenced(tState) ? 0 : clamp01(tState.sendA), 0, 0.01);
    tPan.connect(sendA);
    sendA.connect(graph.reverb.input);
    const sendB = ctx.createGain();
    sendB.gain.setValueAtTime(0, 0);
    sendB.gain.setTargetAtTime(silenced(tState) ? 0 : clamp01(tState.sendB), 0, 0.01);
    tPan.connect(sendB);
    sendB.connect(graph.delay.input);
    trackStrips.push({ gain: tGain, duckGain: tDuckGain, polarity: tPolarity, pan: tPan, insert: tInsert });
  }
  const gs1Hosts = new Map<number, Gs1Host>();
  const gs1Voices = new Map<number, Gs1Voice>();
  const gs1PatchProblems: string[] = [];
  const directOut = options.directOut === true;
  let gs1HostFailures = 0;
  const gs1Verdict = isGs1RoutingEnabled() ? await ensureOfflineGs1Capability({ sampleRate: ctx.sampleRate }) : "unmeasured";
  mark("gs1:capabilityProbe");
  const gs1Available = isGs1RoutingEnabled() && gs1Verdict !== "silent";
  if (!gs1Available && isGs1RoutingEnabled()) {
    console.warn("[render] this browser renders the GS-1 voice silent offline (probe verdict: silent) — chords/lead go to the native engine");
  }
  if (gs1Available && typeof ctx.audioWorklet?.addModule === "function") {
    for (let t = 0; t < numTracks; t++) {
      if (options.stemTrackIdx !== undefined && options.stemTrackIdx !== t) continue;
      if (!stripNeeded[t]) continue;
      const track = pattern.tracks[t];
      const lane = track
        ? resolveGs1Lane(track.track_id, track.instrument, pattern.genre_id, track.gs1Patch, track.gs1PatchOverrides)
        : ({ kind: "native" } as const);
      if (lane.kind === "problem") {
        const laneName = track?.laneId ?? track?.track_id ?? `track ${t}`;
        gs1PatchProblems.push(`${laneName}: ${lane.problem}`);
        continue;
      }
      if (lane.kind === "native") continue;
      const voice = lane.voice;
      let host: Gs1Host | null = null;
      for (let attempt = 0; attempt < GS1_HOST_LOAD_ATTEMPTS && !host; attempt++) {
        try {
          const capture = captureRequested(typeof window === "undefined" ? "" : window.location.search);
          const candidate = await createGs1Host({
            context: ctx,
            ...(capture
              ? {
                  captureEvents: true,
                  onEventCapture: (event: unknown) => {
                    const sink = globalThis as unknown as { __gs1Captures?: unknown[] };
                    (sink.__gs1Captures ??= []).push(event);
                  },
                }
              : {}),
          });
          await candidate.ready;
          host = candidate;
        } catch {
          // Retried below; the last failure is counted after the loop.
        }
      }
      if (!host) {
        gs1HostFailures += 1;
        continue;
      }
      applyGs1Voice(host, voice);
      gs1Voices.set(t, voice);
      if (patchNeedsSample(voice.patch)) {
        await host.importSample(generateTextureSample(ctx.sampleRate), ctx.sampleRate);
      }
      if (directOut) host.output.connect(ctx.destination);
      // Safe: the host is only built for a track `stripNeeded` keeps (the loop above skips the rest),
      // so a null strip cannot reach this line.
      else host.output.connect(trackStrips[t]!.insert.input);
      gs1Hosts.set(t, host);
    }
  }
  options.onGs1HostFailures?.(gs1HostFailures);
  mark("gs1:hostBuild");
  options.onGs1PatchProblems?.(gs1PatchProblems);
  if (gs1PatchProblems.length > 0) {
    console.warn(`[render] refused GS-1 patch code(s): ${gs1PatchProblems.join(" | ")}`);
  }
  const drumKit: DrumKitType = options.drumKit || "808";
  const exportSeed = patternSeed(pattern as unknown as { genre_id?: string; bpm?: number; totalSteps?: number });
  const variationSeed = variationSeedFrom(exportSeed);
  const noteVariationOn = options.noteVariation !== false;
  const variationFor = (trackIdx: number, step: number, noteIndex = 0) =>
    noteVariationOn ? polyVoiceVariation(variationSeed, trackIdx, step, noteIndex) : null;
  const openHiHatVoices: Array<{ gains: GainNode[]; stopTime: number; envelope?: DrumVoiceEnvelope }> = [];
  let scheduledVoice = false;
  let plannedAudioLane = false;
  let audioLaneProblems: string[] = [];
  const activeTracks = pattern.tracks
    .map((track: Track, trackIdx: number) => ({ track, trackIdx }))
    .filter(({ track, trackIdx }) => {
      if (options.stemTrackIdx !== undefined && options.stemTrackIdx !== trackIdx) return false;
      const state = mixerStates[trackIdx] || { mute: false, solo: false, volume: 0.8, pan: 0 };
      if (state.mute || (anySolo && !state.solo)) return false;
      if (isAudioLane(track) || sampledLaneIndexes.has(trackIdx)) return false;
      return track.steps && track.steps.some((v) => (v || 0) > 0);
    });
  const scheduleStartedAt = performance.now();
  for (let step = scheduleFrom; step < scheduleTo; step++) {
    const unswungTime = stepTimeAt(step) - timelineOffsetSec;
    activeTracks.forEach(({ track, trackIdx }) => {
      const state = mixerStates[trackIdx] || { mute: false, solo: false, volume: 0.8, pan: 0 };
      const trackLen = track.trackLength && track.trackLength > 0 ? track.trackLength : track.steps.length;
      const stepIdx = trackLen > 0 ? step % trackLen : step;
      const stepVal = track.steps[stepIdx] || 0;
      if (stepVal <= 0) return;
      scheduledVoice = true;
      const probability = track.probability?.[stepIdx];
      if (!probabilityPasses(probability, exportSeed, trackIdx, stepIdx)) {
        return;
      }
      const trackSwingOffset = track.swing !== undefined ? track.swing / 100 : 0;
      const effSwing = Math.max(0, Math.min(0.75, swing + trackSwingOffset));
      const swingOffset = swingOffsetSeconds(step, effSwing, stepLengthAt(step));
      const stepTime = unswungTime + swingOffset;
      const velVal = track.velocity && track.velocity[stepIdx] !== undefined ? track.velocity[stepIdx] : 100;
      const normalizedVel = velVal / 127;
      const pitchVal = track.pitch && track.pitch[stepIdx] !== undefined && track.pitch[stepIdx] !== null ? track.pitch[stepIdx]! : 0;
      const gateVal = track.gate && track.gate[stepIdx] !== undefined ? track.gate[stepIdx] : 0.8;
      const strip = trackStrips[trackIdx]!;
      const trackDest =
        (globalThis as unknown as { __noStrip?: boolean }).__noStrip === true
          ? strip.gain
          : strip.insert.input;
      const trackId = (track.track_id || "").toLowerCase();
      const lowerName = track.name.toLowerCase();
      const synthPreset = resolveInstrumentPreset(track.instrument, trackId);
      const isHatTriplet = (trackId === "hihat" || lowerName.includes("hat")) && stepVal === 3;
      const ratchet = resolveRatchet(track.ratchet?.[stepIdx], isHatTriplet);
      const subDur = stepDur / ratchet;
      for (let r = 0; r < ratchet; r++) {
        const subTime = stepTime + r * subDur;
        const subVel = normalizedVel * ratchetVelocityScale(r, ratchet);
        if (trackId === "kick" || lowerName.includes("kick")) {
          synthesizeKick(ctx, trackDest, subTime, subVel, pitchVal, drumKit, noiseBuf, noisePositionFor(trackIdx, stepIdx, r));
          const duckShape = resolveKickDuckShape(pattern.genre_id, subVel);
          pattern.tracks.forEach((tTrack: Track, tIdx: number) => {
            const tTid = (tTrack.track_id || "").toLowerCase();
            const tName = (tTrack.name || "").toLowerCase();
            if (tTid === "bass" || tName.includes("bass")) {
              const bassStrip = trackStrips[tIdx];
              if (bassStrip?.duckGain) {
                try {
                  scheduleKickDuck(bassStrip.duckGain.gain, subTime, duckShape);
                } catch {
                  // Guard against scheduling errors
                }
              }
            }
          });
        } else if (trackId === "snare" || lowerName.includes("snare")) {
          if (instrumentWantsPercussionVoice(track.instrument)) {
            synthesizePercussion(ctx, trackDest, subTime, subVel, pitchVal, drumKit, noiseBuf, noisePositionFor(trackIdx, stepIdx, r), track.instrument);
          } else {
            synthesizeSnare(ctx, trackDest, subTime, subVel, pitchVal, drumKit, noiseBuf, noisePositionFor(trackIdx, stepIdx, r));
          }
        } else if (trackId === "hihat" || trackId === "hat" || lowerName.includes("hihat") || lowerName.includes("hat")) {
          if (stepVal === 1 || stepVal === 3) {
            for (const openHat of openHiHatVoices) {
              if (openHat.stopTime > subTime) {
                for (const gNode of openHat.gains) {
                  try {
                    const g = gNode.gain;
                    const anchor = openHat.envelope
                      ? Math.max(0.0001, drumEnvelopeLevelAt(openHat.envelope, subTime))
                      : Math.max(0.0001, g.value);
                    g.cancelScheduledValues(subTime);
                    g.setValueAtTime(anchor, subTime);
                    g.exponentialRampToValueAtTime(0.0001, subTime + 0.003);
                  } catch {
                    // Guard against scheduling errors
                  }
                }
              }
            }
          }
          const hatVoice = synthesizeHiHat(ctx, trackDest, subTime, subVel, pitchVal, drumKit, stepVal, subDur, gateVal, noiseBuf, noisePositionFor(trackIdx, stepIdx, r));
          if (stepVal === 2 && hatVoice.gains.length > 0) {
            openHiHatVoices.push({ gains: hatVoice.gains, stopTime: hatVoice.stopTime, envelope: hatVoice.envelope });
            if (openHiHatVoices.length > 16) {
              openHiHatVoices.shift();
            }
          }
        } else if (trackId === "percussion" || trackId === "perc" || lowerName.includes("perc") || lowerName.includes("clap")) {
          synthesizePercussion(ctx, trackDest, subTime, subVel, pitchVal, drumKit, noiseBuf, noisePositionFor(trackIdx, stepIdx, r), track.instrument);
        } else if (trackId === "bass" || lowerName.includes("bass")) {
          const midi = pitchVal > 0 ? pitchVal : 36;
          playPolySynthNote(ctx, trackDest, midi, subTime, subDur * gateVal, subVel, synthPreset, variationFor(trackIdx, stepIdx, r));
        } else if (trackId === "chords" || trackId === "chord" || lowerName.includes("chord") || lowerName.includes("pad")) {
          const midi = pitchVal > 0 ? pitchVal : 60;
          const treatment = resolveChordTreatment(pattern.genre_id, track.instrument);
          const notes = chordNotesForStep(track, stepIdx, midi, pattern.scale, { style: treatment.style });
          const voiceVel = subVel * chordVoiceGain(notes.length);
          const chordDur = soundingDuration(chordNoteDuration(subDur, gateVal, treatment), synthPreset.adsr.attack);
          const chordHost = gs1Hosts.get(trackIdx);
          if (chordHost) {
            const planned = planGs1Notes({
              role: "chords",
              instrument: track.instrument,
              voice: gs1Voices.get(trackIdx),
              notes: notes.map((note, i) => ({ note, time: chordVoiceOnset(subTime, i, treatment), duration: chordDur, velocity: voiceVel })),
              sampleRate: ctx.sampleRate,
              latencyFrames: chordHost.scheduledNoteLatencyFrames,
            });
            if (planned) {
              const capped = capPlanPolyphony(planned);
              capped.notes.forEach((plannedNote, plannedIndex) => {
                const variation = variationFor(trackIdx, stepIdx, plannedIndex);
                chordHost.noteOnAt(plannedNote.note, plannedNote.velocity, plannedNote.atFrame, plannedNote.pan, variation ? variation.detuneCents : undefined);
                chordHost.noteOffAt(plannedNote.note, plannedNote.offFrame);
              });
              return;
            }
          }
          notes.forEach((note, i) => {
            playPolySynthNote(ctx, trackDest, note, chordVoiceOnset(subTime, i, treatment), chordDur, voiceVel, synthPreset, variationFor(trackIdx, stepIdx, i));
          });
        } else if (trackId === "lead" || lowerName.includes("lead")) {
          const midi = pitchVal > 0 ? pitchVal : 72;
          const leadDur = soundingDuration(subDur * gateVal * 1.5, synthPreset.adsr.attack);
          const leadHost = gs1Hosts.get(trackIdx);
          if (leadHost) {
            const planned = planGs1Notes({
              role: "lead",
              instrument: track.instrument,
              voice: gs1Voices.get(trackIdx),
              notes: [{ note: midi, time: subTime, duration: leadDur, velocity: subVel }],
              sampleRate: ctx.sampleRate,
              latencyFrames: leadHost.scheduledNoteLatencyFrames,
            });
            if (planned) {
              const plannedNote = planned.notes[0];
              const variation = variationFor(trackIdx, stepIdx, 0);
              leadHost.noteOnAt(plannedNote.note, plannedNote.velocity, plannedNote.atFrame, plannedNote.pan, variation ? variation.detuneCents : undefined);
              leadHost.noteOffAt(plannedNote.note, plannedNote.offFrame);
              return;
            }
          }
          playPolySynthNote(ctx, trackDest, midi, subTime, leadDur, subVel, synthPreset, variationFor(trackIdx, stepIdx, r));
        } else if (trackId === "fx" || lowerName.includes("fx")) {
          const fxHost = gs1Hosts.get(trackIdx);
          if (fxHost) {
            const planned = planGs1Notes({
              role: "fx",
              instrument: track.instrument,
              voice: gs1Voices.get(trackIdx),
              notes: [{ note: pitchVal > 0 ? pitchVal : 60, time: subTime, duration: soundingDuration(subDur * gateVal * 1.5, synthPreset.adsr.attack), velocity: subVel }],
              sampleRate: ctx.sampleRate,
              latencyFrames: fxHost.scheduledNoteLatencyFrames,
            });
            if (planned) {
              const plannedNote = planned.notes[0];
              const variation = variationFor(trackIdx, stepIdx, 0);
              if (plannedNote) {
                fxHost.noteOnAt(plannedNote.note, plannedNote.velocity, plannedNote.atFrame, plannedNote.pan, variation ? variation.detuneCents : undefined);
                fxHost.noteOffAt(plannedNote.note, plannedNote.offFrame);
              }
              return;
            }
          }
          if (synthPreset === DEFAULT_SYNTH_PRESETS.noiseSweep) {
            synthFX(ctx, trackDest, subTime, subVel, pitchVal, subDur, gateVal);
          } else {
            const midi = pitchVal > 0 ? pitchVal : 72;
            playPolySynthNote(ctx, trackDest, midi, subTime, soundingDuration(subDur * gateVal * 1.5, synthPreset.adsr.attack), subVel, synthPreset, variationFor(trackIdx, stepIdx, r));
          }
        } else {
          synthesizePercussion(ctx, trackDest, subTime, subVel, pitchVal, drumKit, noiseBuf, noisePositionFor(trackIdx, stepIdx, r), track.instrument);
        }
      }
    });
  }
  mark("schedule:voices");
  timings && (timings.phases["meta:scheduleWall"] = (timings.phases["meta:scheduleWall"] ?? 0) + (performance.now() - scheduleStartedAt));
  if (sampledLaneIndexes.size > 0 || pattern.tracks?.some((track) => isAudioLane(track))) {
    plannedAudioLane = true;
    const audioCatalogue = offlineCatalogue;
    const silencedTrackIndexes = mixerStates.map((state, index) => (silenced(state) ? index : -1)).filter((index) => index >= 0);
    const { loader, preparation } = await prepareArrangementAudioLanes({
      pattern,
      ctx,
      catalogue: audioCatalogue,
      bpm,
      ...(patternTempo.length ? { tempoTrack: patternTempo } : {}),
      totalSteps,
      chunkWindow,
      scheduledSteps,
      timelineOffsetSec,
      silencedTrackIndexes,
      ...(options.sampleDecoder ? { sampleDecoder: options.sampleDecoder } : {}),
      ...(options.fetchSfzBytes ? { fetchSfzBytes: options.fetchSfzBytes } : {}),
      ...(options.stemTrackIdx === undefined ? {} : { stemTrackIdx: options.stemTrackIdx }),
    });
    if (preparation.problems.length) audioLaneProblems.push(...preparation.problems);
if (options.prepareOnly) {
  return { prepareOnly: true, ready: preparation.ready, empty: preparation.empty, loaded: preparation.loaded, total: preparation.total, problems: [...audioLaneProblems] };
}
    options.onAudioLanePreparation?.({ loaded: preparation.loaded, total: preparation.total, ready: preparation.ready, empty: preparation.empty, problems: [...preparation.problems] });
    mark("audioLanes:prepareDone");
    const sink = createOfflineSamplerSink({ context: ctx, destination: graph.musicBusInput });
    const report = await scheduleOfflineAudioLanes({
      pattern,
      catalogue: audioCatalogue,
      ...(options.audioLaneCatalogueProblem ? { catalogueProblem: options.audioLaneCatalogueProblem } : {}),
      loader,
      sink,
      bpm,
      ...(patternTempo.length ? { tempoTrack: patternTempo } : {}),
      totalSteps,
      ...(chunkWindow
        ? { stepOffset: chunkWindow.fromStep, stepSpan: scheduledSteps, timeOffsetSec: timelineOffsetSec }
        : {}),
      ...(options.stemTrackIdx === undefined ? {} : { stemTrackIdx: options.stemTrackIdx }),
      silencedTrackIndexes,
    });
    options.onAudioLanes?.(report);
    if (report.lanes.length > 0) scheduledVoice = true;
    audioLaneProblems = report.problems.map((problem) => problem.reason);
  }
  if (!scheduledVoice) {
    onSilenceContext?.({
      expectSilence: true,
      reason:
        audioLaneProblems.length > 0
          ? `every audio lane was reported as not playable (${audioLaneProblems[0]})`
          : plannedAudioLane
            ? "the render contains only audio lanes and none of them resolved to a sample"
            : "the pattern has nothing to play: no audible step on any track and no audio lane in it",
    });
  }
  mark("audioLanes:loadDecodeSchedule");
  const limiterKind = await graph.limiter.ready;
  if (timings) timings.meta = { ...(timings.meta ?? {}), limiterKind };
  mark("limiter:ready");
  options.onLimiterKind?.(limiterKind);
  const busCompressorKind = await graph.busCompressorReady();
  if (timings) timings.meta = { ...(timings.meta ?? {}), busCompressorKind };
  mark("busCompressor:ready");
  if (options.onRenderProgress && typeof (ctx as { suspend?: unknown }).suspend === "function") {
    const onProgress = options.onRenderProgress;
    const suspendable = ctx as { suspend(at: number): Promise<void>; resume(): Promise<void> };
    for (let point = 1; point <= 9; point += 1) {
      const frame = Math.floor((lengthInSamples * point) / 10);
      try {
        void suspendable .suspend(frame / sampleRate)
          .then(() => {
            onProgress(frame, lengthInSamples);
            return suspendable.resume();
          })
          .catch(() => undefined);
      } catch {
        // A host that throws on `suspend` has no progress to give; the render still has to run.
      }
    }
  }
  timings?.onPhase?.("phase:enter", 0, performance.now() - renderStartedAt);
  const renderWallStart = performance.now();
  const rendered = await ctx.startRendering();
  const renderWallMs = performance.now() - renderWallStart;
  mark("offline:startRendering");
  if (timings) {
    timings.phases["meta:startRenderingWall"] = (timings.phases["meta:startRenderingWall"] ?? 0) + renderWallMs;
    timings.phases["meta:renderCallCount"] = (timings.phases["meta:renderCallCount"] ?? 0) + 1;
  }
  if (options.boundaryFadeMs && options.boundaryFadeMs > 0 && options.boundaries?.length) {
    const stepSec = (60 / bpm) / 4;
    const half = Math.max(1, Math.round((options.boundaryFadeMs / 1000 / 2) * rendered.sampleRate));
    for (const boundary of options.boundaries) {
      if (boundary <= 0) continue;
      const boundaryFrames = chunkWindow
        ? (stepTimeAt(boundary) - timelineOffsetSec) * rendered.sampleRate
        : boundary * stepSec * rendered.sampleRate;
      const at = Math.round(boundaryFrames);
      if (at <= 0 || at >= rendered.length) continue;
      for (let channel = 0; channel < rendered.numberOfChannels; channel += 1) {
        const data = rendered.getChannelData(channel);
        const from = Math.max(0, at - half);
        const to = Math.min(rendered.length, at + half);
        for (let i = from; i < to; i += 1) {
          const distance = Math.abs(i - at) / half;
          data[i] *= Math.max(0, Math.min(1, distance));
        }
      }
    }
  }
  const loopFrames = Math.max(1, Math.round((chunkWindow ? chunkLoopSec : totalSteps * stepDur) * rendered.sampleRate));
  const asRequested = <T>(buffer: T): T | AudioBuffer => {
    if (!options.seamlessLoop || loopFrames >= rendered.length) return buffer as unknown as T;
    const source: Float32Array[] = [];
    for (let c = 0; c < rendered.numberOfChannels; c += 1) source.push(rendered.getChannelData(c));
    const folded = foldLoopTail(source, loopFrames, tailFramesOf(rendered.length, loopFrames));
    const loop = ctx.createBuffer(rendered.numberOfChannels, loopFrames, rendered.sampleRate);
    folded.forEach((data, c) => loop.copyToChannel(data, c));
    return loop;
  };
  const compensate = (buffer: AudioBuffer, latencySamples: number): AudioBuffer => {
    if (!Number.isFinite(latencySamples) || latencySamples <= 0) return buffer;
    const compensated = ctx.createBuffer(buffer.numberOfChannels, buffer.length, buffer.sampleRate);
    for (let c = 0; c < buffer.numberOfChannels; c += 1) {
      const source = buffer.getChannelData(c);
      const target = new Float32Array(buffer.length);
      for (let i = 0; i + latencySamples < source.length; i += 1) target[i] = source[i + latencySamples];
      compensated.copyToChannel(target, c);
    }
    return compensated;
  };
  let result: AudioBuffer;
  let renderFinishedAt = 0;
  const finish = (buffer: AudioBuffer): AudioBuffer => {
    if (timings) {
      renderFinishedAt = performance.now();
      timings.phases["meta:totalWall"] = (timings.phases["meta:totalWall"] ?? 0) + (renderFinishedAt - renderStartedAt);
      timings.phases["meta:toFinished"] = renderFinishedAt - renderStartedAt;
      timings.lastFinishedAt = renderFinishedAt;
      timings.onPhase?.("phase:finished", 0, renderFinishedAt - renderStartedAt);
    }
    return buffer;
  };
  if (limiterKind === "worklet") {
    result = asRequested(compensate(rendered, graph.limiter.latencySamples)) as AudioBuffer;
    mark("post:buffers");
    finish(result);
  } else {
    const channels: Float32Array[] = [];
    for (let c = 0; c < rendered.numberOfChannels; c += 1) channels.push(rendered.getChannelData(c));
    const guarded = applyOfflineCeiling(channels, rendered.sampleRate);
    const out = ctx.createBuffer(rendered.numberOfChannels, rendered.length, rendered.sampleRate);
    for (let c = 0; c < rendered.numberOfChannels; c += 1) out.copyToChannel(guarded.channels[c], c);
    result = asRequested(compensate(out, guarded.latencySamples)) as AudioBuffer;
    mark("post:offlineCeilingFallback");
    finish(result);
  }
  return {
    buffer: result,
    fromBar: chunkWindow ? (options.fromBar as number) : 0,
    toBar: chunkWindow ? (options.fromBar as number) + bars : bars,
    sampleRate: result.sampleRate,
    barStartFrame: chunkWindow ? chunkWindow.barStartFrame : 0,
    preRollFrames: chunkWindow ? chunkWindow.preRollFrames : 0,
    chunkEndFrame: (chunkWindow ? chunkWindow.preRollFrames : 0) + Math.round(chunkLoopSec * result.sampleRate),
    tailSec,
    barStartSeconds: chunkWindow ? chunkWindow.barStartSeconds : 0,
    usedPreRoll: Boolean(chunkWindow && chunkWindow.preRollFrames > 0),
  };
}
export function applyOfflineCeiling(
  channels: readonly Float32Array[],
  sampleRate: number
): { channels: Float32Array[]; gainReductionDb: number; latencySamples: number } {
  const result = limitBuffers(
    channels.map((channel) => Float32Array.from(channel)),
    sampleRate,
    { ceilingDb: MASTER_LIMITER_INTERNAL_CEILING_DB }
  );
  return { channels: result.channels, gainReductionDb: result.gainReductionDb, latencySamples: result.latencySamples };
}
function synthFX(ctx: BaseAudioContext, dest: AudioNode, time: number, vel: number, pitchOffset: number, stepDur: number, gateVal: number): void {
  const osc = ctx.createOscillator();
  osc.type = "sawtooth";
  const startF = pitchOffset > 24 ? midiToFreq(pitchOffset, 69) : 880 * Math.pow(2, pitchOffset / 12);
  osc.frequency.setValueAtTime(startF, time);
  const noteDuration = Math.max(0.1, Math.min(3.0, stepDur * gateVal * 1.2));
  osc.frequency.exponentialRampToValueAtTime(90, time + noteDuration * 0.9);
  const filter = ctx.createBiquadFilter();
  filter.type = "bandpass";
  filter.frequency.setValueAtTime(2000, time);
  filter.frequency.exponentialRampToValueAtTime(200, time + noteDuration * 0.9);
  filter.Q.value = 5.0;
  const gain = ctx.createGain();
  gain.gain.setValueAtTime(vel * 0.5, time);
  gain.gain.exponentialRampToValueAtTime(0.001, time + noteDuration);
  osc.connect(filter);
  filter.connect(gain);
  gain.connect(dest);
  osc.start(time);
  osc.stop(time + noteDuration + 0.02);
}
export async function renderSongOffline(
  song: Song,
  options: RenderWavOptions = {}
): Promise<AudioBuffer> {
  const flattened = flattenSong(song);
  if (!flattened.totalBars || flattened.totalSteps <= 0) {
    throw new Error(`cannot render the song: ${flattened.problems.join("; ") || "no playable bars"}`);
  }
  return renderPatternOffline(flattened.pattern, { ...options, bars: options.fromBar ? options.bars : 1 });
}
export async function renderSongChunkOffline(
  song: Song,
  options: RenderWavOptions = {}
): Promise<RenderedChunk> {
  const flattened = flattenSong(song);
  if (!flattened.totalBars || flattened.totalSteps <= 0) {
    throw new Error(`cannot render the song: ${flattened.problems.join("; ") || "no playable bars"}`);
  }
  return renderPatternChunkOffline(flattened.pattern, { ...options, bars: options.fromBar ? options.bars : 1 });
}
export function trimChunkFrames(chunk: RenderedChunk, from: number, to: number): AudioBuffer {
  const start = Math.max(0, Math.min(chunk.buffer.length, Math.floor(from)));
  const end = Math.max(start, Math.min(chunk.buffer.length, Math.floor(to)));
  if (start === 0 && end === chunk.buffer.length) return chunk.buffer;
  const BufferClass = (chunk.buffer as unknown as { constructor: new (channels: number, length: number, sampleRate: number) => AudioBuffer }).constructor;
  const trimmed = new BufferClass(chunk.buffer.numberOfChannels, end - start, chunk.buffer.sampleRate);
  for (let channel = 0; channel < chunk.buffer.numberOfChannels; channel += 1) {
    trimmed.copyToChannel(chunk.buffer.getChannelData(channel).subarray(start, end), channel);
  }
  return trimmed;
}
export async function exportMasterWav(
  pattern: DrumPattern,
  genreId = "groove",
  options: RenderWavOptions = {}
): Promise<ExportedWav> {
  let limiterKind: MasterLimiterKind = "fallback";
  let gs1HostFailures = 0;
  let gs1PatchProblems: string[] = [];
  let workletsUnavailable = false;
  const chunk = await renderPatternChunkOffline(pattern, {
    ...options,
    onLimiterKind: (kind) => {
      limiterKind = kind;
      options.onLimiterKind?.(kind);
    },
    onGs1HostFailures: (count) => {
      gs1HostFailures = count;
      options.onGs1HostFailures?.(count);
    },
    onGs1PatchProblems: (problems) => {
      gs1PatchProblems = [...problems];
      options.onGs1PatchProblems?.(problems);
    },
    onProblems: (problems) => {
      workletsUnavailable = problems.includes(WORKLETS_UNAVAILABLE_PROBLEM);
      options.onProblems?.(problems);
    },
  });
  const audioBuf = trimChunkFrames(chunk, chunk.preRollFrames, chunk.preRollFrames > 0 ? chunk.chunkEndFrame : chunk.buffer.length);
  const wavArrayBuffer = encodeAudioBufferToWav(audioBuf);
  const blob = new Blob([wavArrayBuffer], { type: "audio/wav" });
  const bpm = options.bpm || pattern.bpm || 120;
  const sanitizedGenre = (genreId || "groove").replace(/[^a-z0-9_-]/gi, "_").toLowerCase();
  const windowed = (options.fromBar !== undefined && options.fromBar > 0) || options.windowBars !== undefined;
  const filename = windowed
    ? `${sanitizedGenre}_master_${bpm}bpm_bars${chunk.fromBar}-${chunk.toBar}.wav`
    : `${sanitizedGenre}_master_${bpm}bpm.wav`;
  return {
    blob,
    filename,
    durationSec: audioBuf.duration,
    limiterKind,
    gs1HostFailures,
    gs1PatchProblems,
    workletsUnavailable,
    ...(options.fromBar && options.fromBar > 0
      ? { fromBar: chunk.fromBar, toBar: chunk.toBar }
      : {}),
  };
}
export async function exportStemsWav(
  pattern: DrumPattern,
  genreId = "groove",
  options: RenderWavOptions = {}
): Promise<ExportedStem[]> {
  const bpm = options.bpm || pattern.bpm || 120;
  const sanitizedGenre = (genreId || "groove").replace(/[^a-z0-9_-]/gi, "_").toLowerCase();
  const stems: ExportedStem[] = [];
  for (let i = 0; i < pattern.tracks.length; i++) {
    const track = pattern.tracks[i];
    const trackName = (track.track_id || track.name || `track_${i + 1}`).toLowerCase().replace(/[^a-z0-9_-]/gi, "_");
    let stemGs1Failures = 0;
    let stemPatchProblems: string[] = [];
    let stemWorkletsUnavailable = false;
    const audioBuf = await renderPatternOffline(pattern, {
      ...options,
      stemTrackIdx: i,
      onGs1HostFailures: (count) => {
        stemGs1Failures = count;
      },
      onGs1PatchProblems: (problems) => {
        stemPatchProblems = [...problems];
      },
      onProblems: (problems) => {
        stemWorkletsUnavailable = problems.includes(WORKLETS_UNAVAILABLE_PROBLEM);
        options.onProblems?.(problems);
      },
    });
    const wavArrayBuffer = encodeAudioBufferToWav(audioBuf);
    const blob = new Blob([wavArrayBuffer], { type: "audio/wav" });
    const filename = `${sanitizedGenre}_stem_${trackName}_${bpm}bpm.wav`;
    stems.push({ blob, filename, trackName: track.name, trackIdx: i, gs1HostFailures: stemGs1Failures, gs1PatchProblems: stemPatchProblems, workletsUnavailable: stemWorkletsUnavailable });
  }
  return stems;
}
export async function exportStemsZip(
  pattern: DrumPattern,
  genreId = "groove",
  options: RenderWavOptions = {}
): Promise<{ blob: Blob; filename: string; gs1HostFailures: number; workletsUnavailable: boolean }> {
  const bpm = options.bpm || pattern.bpm || 120;
  const sanitizedGenre = (genreId || "groove").replace(/[^a-z0-9_-]/gi, "_").toLowerCase();
  const zipEntries: { name: string; data: Uint8Array }[] = [];
  let totalGs1Failures = 0;
  let workletsUnavailable = false;
  for (let i = 0; i < pattern.tracks.length; i++) {
    const track = pattern.tracks[i];
    const trackName = (track.track_id || track.name || `track_${i + 1}`).toLowerCase().replace(/[^a-z0-9_-]/gi, "_");
    let stemGs1Failures = 0;
    const audioBuf = await renderPatternOffline(pattern, {
      ...options,
      stemTrackIdx: i,
      onGs1HostFailures: (count) => {
        stemGs1Failures = count;
      },
      onProblems: (problems) => {
        if (problems.includes(WORKLETS_UNAVAILABLE_PROBLEM)) workletsUnavailable = true;
        options.onProblems?.(problems);
      },
    });
    totalGs1Failures += stemGs1Failures;
    const wavArrayBuffer = encodeAudioBufferToWav(audioBuf);
    const filename = `${sanitizedGenre}_stem_${trackName}_${bpm}bpm.wav`;
    zipEntries.push({ name: filename, data: new Uint8Array(wavArrayBuffer) });
  }
  const zipBlob = createZipArchive(zipEntries);
  const zipFilename = `${sanitizedGenre}_stems_${bpm}bpm.zip`;
  return { blob: zipBlob, filename: zipFilename, gs1HostFailures: totalGs1Failures, workletsUnavailable };
}
export function estimateExportMemoryBytes(
  options: { seconds: number; sampleRate: number; tracks: number; stems: boolean }
): { buffers: number; encoded: number; peak: number; megabytes: number } {
  const channels = 2;
  const oneBuffer = Math.max(0, options.seconds) * options.sampleRate * channels * 4;
  const oneEncoded = Math.max(0, options.seconds) * options.sampleRate * channels * 2;
  const buffers = oneBuffer;
  const encoded = options.stems ? oneEncoded * Math.max(1, options.tracks) : oneEncoded;
  const peak = buffers + encoded;
  return { buffers, encoded, peak, megabytes: Math.round(peak / (1024 * 1024)) };
}
export const EXPORT_MEMORY_WARN_BYTES = 220 * 1024 * 1024;
export function triggerWavDownload(blob: Blob, filename: string): void {
  if (typeof window === "undefined") return;
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.style.display = "none";
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  setTimeout(() => {
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  }, 1000);
}
