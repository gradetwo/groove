import { MAX_NOTE_GATE_STEPS, SequencerPattern, SequencerTrack } from "../types/genre";
import { AudioWorkerBridge } from "./AudioWorkerBridge";
import { AudioWorkletClock } from "./AudioWorkletClock";
import { DrumKitType, synthesizeKick, synthesizeSnare, synthesizeHiHat, synthesizePercussion, drumEnvelopeLevelAt, instrumentWantsPercussionVoice, type DrumVoiceEnvelope } from "./DrumKitModels";
import { playPolySynthNote, DEFAULT_SYNTH_PRESETS, SynthPreset } from "./PolySynth";
import { resolveInstrumentPreset } from "./instrumentPresets";
import { EffectsRack, EffectsRackState } from "./EffectsRack";
import { LiveRecorder, QuantizedStepResult } from "./LiveRecorder";
import { initIosAudioUnlock } from "./iosAudioUnlock";
import { ensureLiveGs1Capability, gs1Capability } from "./gs1/gs1Capability";
import { createGs1Host } from "./gs1/Gs1Host";
import { ecosystemBus } from "./ecosystemBus";
import { safeVelocity, safeTime } from "./dspGuards";
import { computeCatchUp, visualLeadSeconds } from "./schedulerMath";
import { ratchetVelocityScale, resolveRatchet } from "./noteEvents";
import { resolveKickDuckShape, scheduleKickDuck } from "./sidechain";
import { swingMovesStep, swingOffsetSeconds } from "./swing";
import { TrackState, deriveTrackStates } from "./trackStates";
import { sampledInstrumentProblems, sampledStandDownIndexes } from "./sampledLanes";
import type { SampleAsset } from "../data/sampleCatalogue";
import { createSeededNoiseBuffer, noisePositionFor } from "./noise";
import { chordVoicingForStep, chordVoiceGain, chordNoteDuration, chordVoiceOnset, CHORD_STRUM_SEC, soundingDuration, type ChordTreatment, chordNotesForStep } from "./chordVoicing";
import { resolveChordTreatment } from "../data/genreVoicing";
import { VoiceRegistry } from "./voiceRegistry";
import { type MasterLimiterHandle, type MasterLimiterKind } from "./MasterLimiter";
import { buildMasterGraph, dbToGain, type MasterGraph } from "./masterGraph";
import { MASTER_DEFAULTS, masterGraphOptions, normaliseMasterSettings, type MasterSettings } from "../data/masterSettings";
import { applyEffectsOverrides, normaliseEffectsOverrides, type EffectsOverrides } from "../data/effectsOverrides";
import { polyVoiceVariation, variationSeedFrom } from "./noteVariation";
import { patternSeed } from "./noteEvents";
import { ChannelStrip } from "./ChannelStripDsp";
import { ensureInsertCompressorWorklet } from "./InsertCompressor";
import { resolveTrackInsertForGenre } from "../data/genreInsert";
import { resolveGroupBus } from "./trackBuses";
import { Gs1VoicePool } from "./gs1/Gs1VoicePool";
import { DEFAULT_GS1_ROUTING_ENABLED, setGs1RoutingEnabled } from "./gs1/gs1Tracks";
import { bypassTrackInsert, type TrackInsertParams } from "../data/trackInsert";
import { applyGenreFxToGraph, delayParamsAtTempo, resolveGenreFx, type GenreFxProfile } from "../data/genreFx";
export type { TrackState } from "./trackStates";
import { isDrumTrack, getDefaultDrumKitForGenre } from "../utils/trackUtils";
import { LOUDNESS_TRIM_MAX_DB, LOUDNESS_TRIM_MIN_DB, getGenreLoudnessTrimDb, resolveGenreMix } from "../data/genreMix";
export type { DrumKitType, EffectsRackState, SynthPreset, QuantizedStepResult };
export interface StepCallbackInfo { step: number; time: number; }
const GS1_DISABLE_GRACE_MS = 3000;
export interface AudioEngineOptions {
  masterSettings?: unknown;
  onStep?: (info: StepCallbackInfo) => void;
  onTrackTrigger?: (trackIndices: number[]) => void;
  onPlay?: () => void;
  onStop?: () => void;
  onDroppedSteps?: (droppedSteps: number) => void;
  createGs1Pool?: (ctx: BaseAudioContext) => Gs1VoicePool;
}
export interface TrackChannelStrip {
  gain: GainNode;
  duckGain: GainNode;
  detectorTap: GainNode;
  polarity: GainNode;
  analyser: AnalyserNode | null;
  insert: ChannelStrip;
  panner: StereoPannerNode | null;
  spatialPanner: PannerNode | null;
  sendA: GainNode;
  sendB: GainNode;
}
export interface SpatialLayoutEntry { azimuth: number; distance: number; elevation: number; }
export class AudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private masterLimiter: MasterLimiterHandle | null = null;
  private analyser: AnalyserNode | null = null;
  private masterAnalyser: AnalyserNode | null = null;
  private analyserL: AnalyserNode | null = null;
  private analyserR: AnalyserNode | null = null;
  private isPlaying: boolean = false;
  private trackStrips: TrackChannelStrip[] = [];
  private masterGraph: MasterGraph | null = null;
  private masterSettings: MasterSettings = MASTER_DEFAULTS;
  private effectsOverrides: EffectsOverrides = {};
  private variationSeedCache: { pattern: unknown; seed: number } | null = null;
  private get variationSeed(): number {
    if (!this.pattern) return 0;
    if (this.variationSeedCache?.pattern !== this.pattern) {
      this.variationSeedCache = { pattern: this.pattern, seed: variationSeedFrom(patternSeed(this.pattern)) };
    }
    return this.variationSeedCache.seed;
  }
  private gs1Pool: Gs1VoicePool | null = null;
  private readonly gs1PoolFactory: ((ctx: BaseAudioContext) => Gs1VoicePool) | null;
  private gs1DisposeTimer: ReturnType<typeof setTimeout> | null = null;
  private appliedInsertRefs: Array<TrackInsertParams | null> = [];
  private readonly resolvedInsertCache = new Map<string, TrackInsertParams>();
  private patternInsertApplications = 0;
  private appliedGenreFx: GenreFxProfile | null = null;
  private genreFxOverride: GenreFxProfile | null = null;
  private isMetronome: boolean = false;
  private isCountIn: boolean = false;
  private loopRange: [number, number] | null = null;
  private spatialEnabled: boolean = false;
  private trackAnalysersEnabled: boolean = false;
  private dryMode: boolean = false;
  private voiceRegistry: VoiceRegistry = new VoiceRegistry(() => (this.ctx ? this.ctx.currentTime : 0));
  private unlockHandler: (() => void) | null = null;
  private workletClock: AudioWorkletClock;
  private workerBridge: AudioWorkerBridge;
  private drumKit: DrumKitType = "808";
  private auditionNoiseCursor = 0;
  private openHiHatVoices: Array<{ gains: GainNode[]; stopTime: number; envelope?: DrumVoiceEnvelope }> = [];
  private isDrumsOnly: boolean = false;
  private masterFxRack: EffectsRack | null = null;
  private liveRecorder: LiveRecorder = new LiveRecorder();
  private bpm: number = 120;
  private swing: number = 0;
  private currentStep: number = 0;
  private resumeStep: number | null = null;
  private nextStepTime: number = 0;
  private scheduleTimerId: any = null;
  private lastSchedulerTickMs = 0;
  private stepQueue: Array<{ step: number; time: number; activeTracks: number[] }> = [];
  private static readonly MAX_STEP_QUEUE = 128;
  private scheduledWindow: Array<{ step: number; time: number; stepDur: number; silenced: Set<number> }> = [];
  private static readonly MAX_SCHEDULED_WINDOW = 64;
  private lastReportedStep: number = -1;
  private rafId: number | null = null;
  private totalSteps: number = 16;
  private resolution: "1/8" | "1/16" | "1/32" = "1/16";
  private timeSignature: string = "4/4";
  private lookaheadMs: number = 20;
  // sample-accurate lookahead: notes are placed on the audio clock ahead of time.
  private scheduleAheadSec: number = 0.20;
  private droppedStepCount: number = 0;
  private schedulingErrorCount: number = 0;
  private pattern: SequencerPattern | null = null;
  private trackStates: TrackState[] = [];
  private previewScope: { trackIdx: number; fromStep: number; toStep: number } | null = null;
  private sampledLaneIndexes: Set<number> = new Set();
  private onStepCallback?: (info: StepCallbackInfo) => void;
  private onTrackTriggerCallback?: (trackIndices: number[]) => void;
  private onPlayCallback?: () => void;
  private onStopCallback?: () => void;
  private onDroppedStepsCallback?: (droppedSteps: number) => void;
  onLoopWrap?: (wrapTimeSeconds: number) => void;
  private noiseBuffer: AudioBuffer | null = null;
  private latencyCompensationMs: number = 0;
  private hearingProtection: boolean = true;
  private maxVolumeLimit: number = 0.85;
  private gs1Enabled: boolean = DEFAULT_GS1_ROUTING_ENABLED;
  private currentMasterVolume: number = 0.8;
  private appliedLoudnessTrimDb: number = 0;
  private loudnessTrimOverrideDb: number | null = null;
  constructor(options?: AudioEngineOptions) {
    if (options?.masterSettings !== undefined) this.masterSettings = normaliseMasterSettings(options.masterSettings);
    if (options?.onStep) this.onStepCallback = options.onStep;
    if (options?.onTrackTrigger) this.onTrackTriggerCallback = options.onTrackTrigger;
    if (options?.onPlay) this.onPlayCallback = options.onPlay;
    if (options?.onStop) this.onStopCallback = options.onStop;
    if (options?.onDroppedSteps) this.onDroppedStepsCallback = options.onDroppedSteps;
    this.gs1PoolFactory = options?.createGs1Pool ?? null;
    this.workerBridge = new AudioWorkerBridge();
    this.workletClock = new AudioWorkletClock();
    this.workletClock.setOnTick((_now) => {
      this.schedulerLoop();
    });
    this.loadAudioSettings();
    setGs1RoutingEnabled(this.gs1Enabled);
    this.initAudioContext();
  }
  private masterGraphOptions(): Parameters<typeof buildMasterGraph>[1] {
    return { analysers: true, loudnessTrimDb: this.appliedLoudnessTrimDb, ...masterGraphOptions(this.masterSettings), busCompDetector: "internal", limiterDetector: "internal" };
  }
  public initAudioContext(): AudioContext | null {
    if (typeof window === "undefined") return null;
    try {
      if (!this.ctx) {
        const AudioContextClass = window.AudioContext || (window as any).webkitAudioContext;
        if (AudioContextClass) {
          this.ctx = new AudioContextClass();
          const graph = buildMasterGraph(this.ctx, this.masterGraphOptions());
          this.masterGraph = graph;
          this.masterGain = graph.masterGain;
          this.gs1Pool?.dispose();
          this.gs1Pool = this.gs1PoolFactory
            ? this.gs1PoolFactory(this.ctx)
            : new Gs1VoicePool(this.ctx);
          this.masterLimiter = graph.limiter;
          this.masterFxRack = graph.fxRack;
          this.analyser = graph.analyser;
          this.masterAnalyser = graph.masterAnalyser;
          this.analyserL = graph.analyserL;
          this.analyserR = graph.analyserR;
          this.createNoiseBuffer();
          this.setupTrackStrips(16);
          ensureInsertCompressorWorklet(this.ctx)
            .then((loaded) => {
              if (!loaded || !this.ctx || !this.masterGraph) return;
              this.releaseTrackStrips();
              this.setupTrackStrips(Math.max(16, this.pattern?.tracks?.length || 0));
            })
            .catch(() => {});
          this.workletClock.init(this.ctx).catch(() => {});
        }
      }
      if (this.ctx) {
        initIosAudioUnlock(this.ctx);
      }
      if (this.ctx && this.ctx.state === "suspended") {
        this.cleanupUnlockListeners();
        this.unlockHandler = () => {
          if (this.ctx && this.ctx.state === "suspended") {
            this.ctx.resume().catch(() => {});
          }
          initIosAudioUnlock(this.ctx).unlock();
          this.cleanupUnlockListeners();
        };
        window.addEventListener("click", this.unlockHandler, { once: true });
        window.addEventListener("touchstart", this.unlockHandler, { once: true });
        window.addEventListener("keydown", this.unlockHandler, { once: true });
      }
    } catch (e) {
      console.warn("[AudioEngine] Error initializing AudioContext:", e);
    }
    return this.ctx;
  }
  private cleanupUnlockListeners(): void {
    if (typeof window === "undefined" || !this.unlockHandler) return;
    window.removeEventListener("click", this.unlockHandler);
    window.removeEventListener("touchstart", this.unlockHandler);
    window.removeEventListener("keydown", this.unlockHandler);
    this.unlockHandler = null;
  }
  public async resume(): Promise<void> {
    initIosAudioUnlock(this.ctx).unlock();
    if (this.ctx && this.ctx.state === "suspended") {
      try {
        await this.ctx.resume();
      } catch (e) {
        console.warn("[AudioEngine] Error resuming AudioContext:", e);
      }
    }
  }
  private createNoiseBuffer(): void {
    if (!this.ctx) return;
    this.noiseBuffer = createSeededNoiseBuffer(this.ctx, 2);
  }
  public getSpatialSlot(idx: number, total = 8): SpatialLayoutEntry {
    const clampedTotal = Math.max(2, total);
    const t = clampedTotal === 1 ? 0.5 : idx / (clampedTotal - 1);
    const azimuth = -70 + t * 140;
    const distance = 1 + (idx % 3) * 0.25;
    const elevation = idx % 2 === 0 ? 4 : -4;
    return { azimuth, distance, elevation };
  }
  private applyPannerPosition(panner: PannerNode, slot: SpatialLayoutEntry): void {
    const { azimuth, distance, elevation } = slot;
    const azimuthRad = (azimuth * Math.PI) / 180;
    const elevationRad = (elevation * Math.PI) / 180;
    const x = Math.sin(azimuthRad) * Math.cos(elevationRad) * distance;
    const y = Math.sin(elevationRad) * distance;
    const z = -Math.cos(azimuthRad) * Math.cos(elevationRad) * distance;
    try {
      const anyPanner = panner as unknown as { positionX?: AudioParam; positionY?: AudioParam; positionZ?: AudioParam; };
      if (anyPanner.positionX && anyPanner.positionY && anyPanner.positionZ) {
        const now = this.ctx ? this.ctx.currentTime : 0;
        anyPanner.positionX.setValueAtTime(x, now);
        anyPanner.positionY.setValueAtTime(y, now);
        anyPanner.positionZ.setValueAtTime(z, now);
      } else if (typeof (panner as unknown as { setPosition?: (x: number, y: number, z: number) => void }).setPosition === "function") {
        (panner as unknown as { setPosition: (x: number, y: number, z: number) => void }).setPosition(x, y, z);
      }
    } catch {
      // Position is cosmetic for the mix; never let it break playback.
    }
  }
  public setSpatialMode(enabled: boolean): void {
    if (this.spatialEnabled === enabled) return;
    this.spatialEnabled = enabled;
    if (!this.ctx) return;
    const tracksToBuild = Math.max(16, this.pattern?.tracks?.length || 0);
    this.releaseTrackStrips();
    this.setupTrackStrips(tracksToBuild);
  }
  public enableTrackAnalysers(enabled: boolean): void {
    if (this.trackAnalysersEnabled === enabled) return;
    this.trackAnalysersEnabled = enabled;
    if (!this.ctx) return;
    const tracksToBuild = Math.max(16, this.pattern?.tracks?.length || 0);
    this.releaseTrackStrips();
    this.setupTrackStrips(tracksToBuild);
  }
  public areTrackAnalysersEnabled(): boolean {
    return this.trackAnalysersEnabled;
  }
  public getTrackAnalyser(trackIdx: number): AnalyserNode | null {
    return this.trackStrips[trackIdx]?.analyser ?? null;
  }
  public getTrackStrips(): readonly TrackChannelStrip[] {
    return this.trackStrips;
  }
  public getSpatialMode(): boolean {
    return this.spatialEnabled;
  }
  public getSpatialLayout(trackCount = 8): SpatialLayoutEntry[] {
    return Array.from({ length: trackCount }, (_, i) => this.getSpatialSlot(i, trackCount));
  }
  public isDryMode(): boolean {
    return this.dryMode;
  }
  public getDryMode(): boolean {
    return this.dryMode;
  }
  public setDryMode(enabled: boolean): void {
    if (this.dryMode === enabled) return;
    this.dryMode = enabled;
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    this.trackStrips.forEach((strip, idx) => {
      if (!strip) return;
      if (enabled) {
        strip.insert.setParams(bypassTrackInsert());
        if (strip.sendA) this.rampParam(strip.sendA.gain, 0, now);
        if (strip.sendB) this.rampParam(strip.sendB.gain, 0, now);
      } else {
        const track = this.pattern?.tracks[idx];
        const insert = track ? this.resolveInsertFor(track) : bypassTrackInsert();
        strip.insert.setParams(insert);
        const state = this.trackStates[idx];
        const isSilenced = !this.isTrackAudible(track, idx, this.trackStates.some((t) => t.solo));
        if (strip.sendA && state?.sendA !== undefined) {
          this.rampParam(strip.sendA.gain, isSilenced ? 0 : Math.max(0, Math.min(1.0, state.sendA)), now);
        }
        if (strip.sendB && state?.sendB !== undefined) {
          this.rampParam(strip.sendB.gain, isSilenced ? 0 : Math.max(0, Math.min(1.0, state.sendB)), now);
        }
      }
    });
    if (this.masterGraph) {
      if (enabled) {
        applyEffectsOverrides(this.masterGraph, { reverb: { enabled: false }, delay: { enabled: false, feedback: 0 }, rack: { filterEnabled: false, saturationEnabled: false, chorusEnabled: false, bitcrusherEnabled: false } });
      } else {
        if (this.appliedGenreFx) {
          applyGenreFxToGraph(this.masterGraph, this.appliedGenreFx, this.pattern?.bpm || this.bpm);
        }
        applyEffectsOverrides(this.masterGraph, this.effectsOverrides);
      }
    }
  }
  private releaseTrackStrips(): void {
    for (const strip of this.trackStrips) {
      try {
        strip.gain.disconnect();
        strip.duckGain.disconnect();
        strip.polarity.disconnect();
        strip.analyser?.disconnect();
        strip.panner?.disconnect();
        strip.spatialPanner?.disconnect();
        strip.insert.dispose();
        strip.sendA.disconnect();
        strip.sendB.disconnect();
      } catch {
        /* already disconnected */
      }
    }
    this.trackStrips = [];
    this.appliedInsertRefs = [];
    this.openHiHatVoices = [];
  }
  public getScrubTarget(): { ctx: AudioContext; destination: AudioNode } | null {
    if (!this.ctx) return null;
    const destination = this.masterGraph ? this.masterGraph.musicBusInput : this.masterGain;
    if (!destination) return null;
    return { ctx: this.ctx, destination };
  }
  private busInputFor(trackIdx: number): GainNode {
    const fallback = this.masterGain!;
    if (!this.masterGraph) return fallback;
    const track = this.pattern?.tracks[trackIdx];
    const bus = resolveGroupBus(track?.track_id, track?.name);
    return bus === "drum" ? this.masterGraph.drumBusInput : this.masterGraph.musicBusInput;
  }
  private setupTrackStrips(numTracks?: number): void {
    if (!this.ctx || !this.masterGain) return;
    const count = numTracks ?? Math.max(16, this.pattern?.tracks?.length || 0);
    this.trackStrips = [];
    for (let i = 0; i < count; i++) {
      const role = this.pattern?.tracks[i]?.track_id;
      const insert = new ChannelStrip(this.ctx, this.dryMode ? bypassTrackInsert() : (this.pattern?.tracks[i]?.insert ?? resolveTrackInsertForGenre(role, this.pattern?.genre_id)));
      const duckGain = this.ctx.createGain();
      duckGain.gain.setValueAtTime(1, this.ctx.currentTime);
      const gain = this.ctx.createGain();
      gain.gain.setValueAtTime(0.8, this.ctx.currentTime);
      insert.output.connect(duckGain);
      duckGain.connect(gain);
      const detectorTap = this.ctx.createGain();
      detectorTap.gain.setValueAtTime(0.8, this.ctx.currentTime);
      insert.output.connect(detectorTap);
      const detectorBus = this.masterGraph?.duckDetectorInput ?? null;
      if (detectorBus) detectorTap.connect(detectorBus);
      const polarity = this.ctx.createGain();
      polarity.gain.setValueAtTime(1, this.ctx.currentTime);
      let analyser: AnalyserNode | null = null;
      let stripOut: AudioNode = polarity;
      if (this.trackAnalysersEnabled && typeof this.ctx.createAnalyser === "function") {
        analyser = this.ctx.createAnalyser();
        analyser.fftSize = 256;
        analyser.smoothingTimeConstant = 0.6;
        polarity.connect(analyser);
        stripOut = analyser;
      }
      let panner: StereoPannerNode | null = null;
      let spatialPanner: PannerNode | null = null;
      if (this.spatialEnabled && typeof this.ctx.createPanner === "function") {
        spatialPanner = this.ctx.createPanner();
        spatialPanner.panningModel = "HRTF";
        spatialPanner.distanceModel = "inverse";
        spatialPanner.refDistance = 1;
        spatialPanner.maxDistance = 12;
        spatialPanner.rolloffFactor = 0.6;
        const slot = this.getSpatialSlot(i, numTracks);
        this.applyPannerPosition(spatialPanner, slot);
        gain.connect(polarity);
        stripOut.connect(spatialPanner);
        spatialPanner.connect(this.busInputFor(i));
      } else if (typeof this.ctx.createStereoPanner === "function") {
        panner = this.ctx.createStereoPanner();
        panner.pan.setValueAtTime(0, this.ctx.currentTime);
        gain.connect(polarity);
        stripOut.connect(panner);
        panner.connect(this.busInputFor(i));
      } else {
        gain.connect(polarity);
        stripOut.connect(this.busInputFor(i));
      }
      const sendTap: AudioNode = panner ?? spatialPanner ?? stripOut;
      const sendA = this.ctx.createGain();
      sendA.gain.setValueAtTime(0, this.ctx.currentTime);
      if (this.masterGraph) {
        sendTap.connect(sendA);
        sendA.connect(this.masterGraph.reverb.input);
      }
      const sendB = this.ctx.createGain();
      sendB.gain.setValueAtTime(0, this.ctx.currentTime);
      if (this.masterGraph) {
        sendTap.connect(sendB);
        sendB.connect(this.masterGraph.delay.input);
      }
      this.trackStrips.push({ gain, duckGain, detectorTap, polarity, analyser, panner, spatialPanner, sendA, sendB, insert });
    }
    this.syncTrackGains();
  }
  public getTrackDestination(trackIdx: number): AudioNode {
    return this.trackStrips[trackIdx]?.insert.input || this.masterGain!;
  }
  public setPattern(pattern: SequencerPattern, resetStates = false): void {
    const audibilityBefore = this.audibilitySnapshot();
    this.pattern = pattern;
    this.sampledLaneIndexes = new Set();
    this.gs1Pool?.setGenre(pattern?.genre_id ?? null);
    const neededTracks = Math.max(16, pattern.tracks?.length || 0);
    if (this.ctx && this.trackStrips.length < neededTracks) {
      this.releaseTrackStrips();
      this.setupTrackStrips(neededTracks);
    }
    if (pattern.totalSteps) {
      this.totalSteps = pattern.totalSteps;
    } else if (pattern.tracks && pattern.tracks.length > 0 && pattern.tracks[0].steps) {
      this.totalSteps = pattern.tracks[0].steps.length;
    } else {
      this.totalSteps = 16;
    }
    if (pattern.resolution) {
      this.resolution = pattern.resolution;
    }
    if (pattern.timeSignature) {
      this.timeSignature = pattern.timeSignature;
    }
    if (resetStates) {
      if (typeof pattern.bpm === "number" && pattern.bpm > 0) {
        this.setBpm(pattern.bpm);
      }
      if (typeof pattern.swing === "number") {
        this.setSwing(pattern.swing > 1 ? pattern.swing / 100 : pattern.swing);
      }
      const genreId = (pattern as any).genre_id || (pattern as any).genreId;
      if (genreId) {
        this.setDrumKit(getDefaultDrumKitForGenre({ id: genreId }));
      }
    }
    if (resetStates || this.trackStates.length !== pattern.tracks.length) {
      this.trackStates = deriveTrackStates(pattern);
    } else {
      pattern.tracks.forEach((t, idx) => {
        if (this.trackStates[idx]) {
          if (t.mute !== undefined) this.trackStates[idx].mute = Boolean(t.mute);
          if (t.solo !== undefined) this.trackStates[idx].solo = Boolean(t.solo);
          if (t.volume !== undefined) this.trackStates[idx].volume = t.volume;
          if (t.pan !== undefined) this.trackStates[idx].pan = t.pan;
          if (t.sendA !== undefined) this.trackStates[idx].sendA = t.sendA;
          if (t.sendB !== undefined) this.trackStates[idx].sendB = t.sendB;
        }
      });
    }
    this.pattern?.tracks.forEach((track, idx) => {
      const resolved = this.resolveInsertFor(track);
      if (this.appliedInsertRefs[idx] === resolved) return;
      this.appliedInsertRefs[idx] = resolved;
      this.patternInsertApplications += 1;
      this.setTrackInsert(idx, this.dryMode ? bypassTrackInsert() : resolved);
    });
    this.syncTrackGains();
    this.applyLoudnessTrimForPattern(pattern);
    this.applyGenreFxForPattern(pattern);
    this.revoiceStepsThatBecameAudible(audibilityBefore);
  }
  public prepareSampledLanes(catalogue: readonly SampleAsset[]): { stoodDown: number[]; problems: string[] } {
    const pattern = this.pattern;
    if (!pattern) {
      this.sampledLaneIndexes = new Set();
      return { stoodDown: [], problems: [] };
    }
    const stoodDown = sampledStandDownIndexes(pattern, catalogue);
    this.sampledLaneIndexes = new Set(stoodDown.keys());
    return { stoodDown: [...stoodDown.keys()], problems: sampledInstrumentProblems(pattern, catalogue) };
  }
  public sampledLanesStoodDown(): number[] {
    return [...this.sampledLaneIndexes];
  }
  private rampParam(param: AudioParam | null | undefined, target: number, now: number): void {
    if (!param) return;
    try {
      if (Math.abs(param.value - target) < 1e-4) return;
      if (typeof param.setTargetAtTime === "function") {
        if (typeof param.cancelScheduledValues === "function") param.cancelScheduledValues(now);
        param.setTargetAtTime(target, now, 0.01);
      } else if (typeof param.setValueAtTime === "function") {
        param.setValueAtTime(target, now);
      }
    } catch {
      /* Mixer cosmetics must never break playback. */
    }
  }
  public setTrackInsert(trackIdx: number, patch: Partial<TrackInsertParams>): void {
    const strip = this.trackStrips[trackIdx];
    if (!strip) return;
    strip.insert.setParams(patch);
  }
  public getTrackCompressorReductionDb(trackIdx: number): number {
    return this.trackStrips[trackIdx]?.insert.getCompressorReductionDb() ?? 0;
  }
  public getTrackInsert(trackIdx: number): TrackInsertParams | null {
    const strip = this.trackStrips[trackIdx];
    return strip ? strip.insert.getParams() : null;
  }
  private resolveInsertFor(track: SequencerTrack): TrackInsertParams {
    if (track.insert) return track.insert;
    const key = `${this.pattern?.genre_id ?? ""}|${track.track_id}`;
    const cached = this.resolvedInsertCache.get(key);
    if (cached) return cached;
    if (this.resolvedInsertCache.size > 512) this.resolvedInsertCache.clear();
    const resolved = resolveTrackInsertForGenre(track.track_id, this.pattern?.genre_id);
    this.resolvedInsertCache.set(key, resolved);
    return resolved;
  }
  public getPatternInsertApplications(): number {
    return this.patternInsertApplications;
  }
  public syncTrackGains(): void {
    if (!this.ctx || this.trackStrips.length === 0) return;
    const anySolo = this.trackStates.some((t) => t.solo);
    const now = this.ctx.currentTime;
    this.trackStates.forEach((state, idx) => {
      const strip = this.trackStrips[idx];
      if (!strip) return;
      const track = this.pattern?.tracks[idx];
      const isSilenced = !this.isTrackAudible(track, idx, anySolo);
      const targetGain = isSilenced ? 0 : state.volume !== undefined ? Math.max(0, Math.min(2.0, state.volume)) : 0.8;
      try {
        if (typeof strip.gain.gain.cancelScheduledValues === "function") {
          strip.gain.gain.cancelScheduledValues(now);
        }
        if (typeof strip.gain.gain.setTargetAtTime === "function") {
          strip.gain.gain.setTargetAtTime(targetGain, now, 0.005);
        } else if (typeof strip.gain.gain.setValueAtTime === "function") {
          strip.gain.gain.setValueAtTime(targetGain, now);
        }
      } catch (_) {
        try {
          if (typeof strip.gain.gain.setValueAtTime === "function") {
            strip.gain.gain.setValueAtTime(targetGain, now);
          }
        } catch (_) {}
      }
      try {
        strip.detectorTap.gain.setTargetAtTime(targetGain, now, 0.005);
      } catch (_) {
        try {
          strip.detectorTap.gain.setValueAtTime(targetGain, now);
        } catch (_) {}
      }
      try {
        const target = state.phaseInvert ? -1 : 1;
        if (strip.polarity.gain.value !== target) {
          if (typeof strip.polarity.gain.cancelScheduledValues === "function") {
            strip.polarity.gain.cancelScheduledValues(now);
          }
          if (typeof strip.polarity.gain.linearRampToValueAtTime === "function") {
            strip.polarity.gain.linearRampToValueAtTime(target, now + 0.001);
          } else {
            strip.polarity.gain.setValueAtTime(target, now);
          }
        }
      } catch {
        /* polarity is cosmetic for the mix; never let it break playback */
      }
      if (state.pan !== undefined && strip.panner) {
        this.rampParam(strip.panner.pan, Math.max(-1.0, Math.min(1.0, state.pan)), now);
      }
      if (state.pan !== undefined && strip.spatialPanner) {
        const base = this.getSpatialSlot(idx, this.trackStates.length || 8);
        const shifted: SpatialLayoutEntry = { ...base, azimuth: Math.max(-90, Math.min(90, base.azimuth + Math.max(-1, Math.min(1, state.pan)) * 30)) };
        this.applyPannerPosition(strip.spatialPanner, shifted);
      }
      if (state.sendA !== undefined && strip.sendA) {
        this.rampParam(strip.sendA.gain, this.dryMode || isSilenced ? 0 : Math.max(0, Math.min(1.0, state.sendA)), now);
      }
      if (state.sendB !== undefined && strip.sendB) {
        this.rampParam(strip.sendB.gain, this.dryMode || isSilenced ? 0 : Math.max(0, Math.min(1.0, state.sendB)), now);
      }
    });
  }
  public setTotalSteps(steps: number): void {
    this.totalSteps = Math.max(4, steps);
  }
  public getTotalSteps(): number {
    return this.totalSteps;
  }
  public setResolution(resolution: "1/8" | "1/16" | "1/32"): void {
    this.resolution = resolution;
  }
  public getResolution(): "1/8" | "1/16" | "1/32" {
    return this.resolution;
  }
  public setTimeSignature(sig: string): void {
    this.timeSignature = sig;
  }
  public getTimeSignature(): string {
    return this.timeSignature;
  }
  public getStepDuration(): number {
    const beatSec = 60.0 / this.bpm;
    const parts = (this.timeSignature || "4/4").split("/");
    const denom = parseInt(parts[1], 10) || 4;
    const baseSec = denom === 8 ? beatSec / 2 : denom === 2 ? beatSec * 2 : beatSec;
    if (this.resolution === "1/8") {
      return baseSec / 2;
    } else if (this.resolution === "1/32") {
      return baseSec / 8;
    }
    return baseSec / 4;
  }
  public setBpm(bpm: number): void {
    this.bpm = Math.max(30, Math.min(300, bpm));
    if (this.appliedGenreFx?.delayDivision && this.masterGraph) {
      this.masterGraph.delay.setParams(delayParamsAtTempo(this.appliedGenreFx, this.bpm));
      applyEffectsOverrides(this.masterGraph, this.effectsOverrides);
    }
    ecosystemBus.publishClockSync(this.bpm, this.isPlaying, this.currentStep);
  }
  public setSwing(swing: number): void {
    this.swing = Math.max(0, Math.min(0.75, swing));
  }
  public getBpm(): number {
    return this.bpm;
  }
  public getSwing(): number {
    return this.swing;
  }
  private loadAudioSettings(): void {
    if (typeof localStorage === "undefined") return;
    try {
      const raw = localStorage.getItem("groove_audio_settings_v1");
      if (raw) {
        const parsed = JSON.parse(raw);
        if (typeof parsed.latencyCompensationMs === "number") {
          this.latencyCompensationMs = parsed.latencyCompensationMs;
        }
        if (typeof parsed.hearingProtection === "boolean") {
          this.hearingProtection = parsed.hearingProtection;
        }
        if (typeof parsed.maxVolumeLimit === "number") {
          this.maxVolumeLimit = parsed.maxVolumeLimit;
        }
        if (typeof parsed.gs1Enabled === "boolean") {
          this.gs1Enabled = parsed.gs1Enabled;
        }
        if (typeof parsed.masterVolume === "number") {
          this.currentMasterVolume = Math.max(0, Math.min(1, parsed.masterVolume));
        }
      }
    } catch {
      // Ignore storage parse error
    }
  }
  private saveAudioSettings(): void {
    if (typeof localStorage === "undefined") return;
    try {
      const data = {
        latencyCompensationMs: this.latencyCompensationMs,
        hearingProtection: this.hearingProtection,
        maxVolumeLimit: this.maxVolumeLimit,
        gs1Enabled: this.gs1Enabled,
        masterVolume: this.currentMasterVolume,
      };
      localStorage.setItem("groove_audio_settings_v1", JSON.stringify(data));
    } catch {
      // Ignore storage write error
    }
  }
  public getOutputLatency(): number {
    if (!this.ctx) return 0;
    const lat = (this.ctx as any).outputLatency || (this.ctx as any).baseLatency || 0;
    return Math.round(lat * 1000);
  }
  public getLatencyCompensation(): number {
    return this.latencyCompensationMs;
  }
  public getMasterLimiterLatencySeconds(): number {
    return this.masterLimiter ? this.masterLimiter.latencySeconds : 0;
  }
  public getMasterLimiterKind(): MasterLimiterKind {
    return this.masterLimiter ? this.masterLimiter.kind : "fallback";
  }
  public setLatencyCompensation(ms: number): void {
    this.latencyCompensationMs = Math.max(-100, Math.min(100, ms));
    this.saveAudioSettings();
  }
  public isHearingProtectionEnabled(): boolean {
    return this.hearingProtection;
  }
  public getGs1Diagnostics(): { enabled: boolean; hosts: Array<Record<string, unknown>> } {
    return { enabled: this.gs1Enabled, hosts: this.gs1Pool?.status() ?? [] };
  }
  public isGs1Enabled(): boolean {
    return this.gs1Enabled;
  }
  public setGs1Enabled(enabled: boolean): void {
    this.gs1Enabled = enabled;
    setGs1RoutingEnabled(enabled);
    if (!enabled) {
      this.gs1Pool?.releaseAll();
      this.clearGs1DisposeTimer();
      this.gs1DisposeTimer = setTimeout(() => {
        this.gs1DisposeTimer = null;
        this.gs1Pool?.dispose();
        this.gs1Pool = null;
      }, GS1_DISABLE_GRACE_MS);
    } else {
      this.clearGs1DisposeTimer();
    }
    this.saveAudioSettings();
  }
  private clearGs1DisposeTimer(): void {
    if (this.gs1DisposeTimer !== null) {
      clearTimeout(this.gs1DisposeTimer);
      this.gs1DisposeTimer = null;
    }
  }
  public setHearingProtection(enabled: boolean): void {
    this.hearingProtection = enabled;
    this.setMasterVolume(this.currentMasterVolume);
    this.saveAudioSettings();
  }
  public getMaxVolumeLimit(): number {
    return this.maxVolumeLimit;
  }
  public setMaxVolumeLimit(limit: number): void {
    this.maxVolumeLimit = Math.max(0.1, Math.min(1.0, limit));
    this.setMasterVolume(this.currentMasterVolume);
    this.saveAudioSettings();
  }
  public getMasterVolume(): number {
    return this.currentMasterVolume;
  }
  public getEffectiveMasterVolume(): number {
    return this.hearingProtection ? Math.min(this.maxVolumeLimit, this.currentMasterVolume) : this.currentMasterVolume;
  }
  public getEffectsOverrides(): EffectsOverrides {
    return this.effectsOverrides;
  }
  public setEffectsOverrides(patch: unknown): EffectsOverrides {
    this.effectsOverrides = normaliseEffectsOverrides(patch);
    if (this.masterGraph) applyEffectsOverrides(this.masterGraph, this.effectsOverrides);
    return this.effectsOverrides;
  }
  public getMasterSettings(): MasterSettings {
    return this.masterSettings;
  }
  public setMasterSettings(next: unknown): MasterSettings {
    this.masterSettings = normaliseMasterSettings(next);
    this.rebuildMasterGraph();
    return this.masterSettings;
  }
  public rebuildMasterGraph(): void {
    if (!this.ctx || typeof window === "undefined") return;
    const wasPlaying = this.isPlaying;
    if (wasPlaying) this.stop();
    this.releaseTrackStrips();
    this.masterGraph?.dispose();
    this.masterGraph = buildMasterGraph(this.ctx, this.masterGraphOptions());
    this.masterGain = this.masterGraph.masterGain;
    this.masterLimiter = this.masterGraph.limiter;
    this.masterFxRack = this.masterGraph.fxRack;
    this.analyser = this.masterGraph.analyser;
    this.masterAnalyser = this.masterGraph.masterAnalyser;
    this.analyserL = this.masterGraph.analyserL;
    this.analyserR = this.masterGraph.analyserR;
    this.setupTrackStrips(Math.max(16, this.pattern?.tracks?.length || 0));
    if (wasPlaying) void this.play();
  }
  public setMasterVolume(vol: number): void {
    this.currentMasterVolume = Math.max(0, Math.min(1.0, vol));
    const effective = this.hearingProtection
      ? Math.min(this.maxVolumeLimit, this.currentMasterVolume)
      : this.currentMasterVolume;
    if (this.masterGain && this.ctx) {
      const param = this.masterGain.gain;
      const now = this.ctx.currentTime;
      param.cancelScheduledValues(now);
      param.setValueAtTime(Math.max(0.0001, param.value), now);
      param.setTargetAtTime(Math.max(0.0001, effective), now, 0.015);
    }
    this.saveAudioSettings();
  }
  public setLoudnessTrimDb(db: number | null): void {
    if (db === null || !Number.isFinite(db)) {
      this.loudnessTrimOverrideDb = null;
      if (this.pattern) {
        this.applyLoudnessTrimForPattern(this.pattern);
      } else {
        this.applyLoudnessTrim(0);
      }
      return;
    }
    this.loudnessTrimOverrideDb = Math.max(LOUDNESS_TRIM_MIN_DB, Math.min(LOUDNESS_TRIM_MAX_DB, db));
    this.applyLoudnessTrim(this.loudnessTrimOverrideDb);
  }
  public getLoudnessTrimDb(): number {
    return this.appliedLoudnessTrimDb;
  }
  public getLoudnessTrimGain(): number {
    return dbToGain(this.appliedLoudnessTrimDb);
  }
  private applyLoudnessTrimForPattern(pattern: SequencerPattern): void {
    if (this.loudnessTrimOverrideDb !== null) {
      this.applyLoudnessTrim(this.loudnessTrimOverrideDb);
      return;
    }
    this.applyLoudnessTrim(resolveGenreMix(pattern.genre_id) ? getGenreLoudnessTrimDb(pattern.genre_id) : 0);
  }
  private applyGenreFxForPattern(pattern: SequencerPattern): void {
    if (this.genreFxOverride) {
      this.applyGenreFx(this.genreFxOverride, pattern.bpm || this.bpm);
      return;
    }
    this.applyGenreFx(resolveGenreFx(pattern.genre_id), pattern.bpm || this.bpm);
  }
  private applyGenreFx(fx: GenreFxProfile | null, playingBpm: number): void {
    this.appliedGenreFx = fx;
    if (this.masterGraph && fx) {
      applyGenreFxToGraph(this.masterGraph, fx, playingBpm);
    }
    if (this.masterGraph) applyEffectsOverrides(this.masterGraph, this.effectsOverrides);
  }
  public getAppliedGenreFx(): GenreFxProfile | null {
    return this.appliedGenreFx;
  }
  public setGenreFxOverride(fx: GenreFxProfile | null): void {
    this.genreFxOverride = fx;
    if (this.pattern) this.applyGenreFxForPattern(this.pattern);
  }
  private applyLoudnessTrim(db: number): void {
    const clamped = Math.max(LOUDNESS_TRIM_MIN_DB, Math.min(LOUDNESS_TRIM_MAX_DB, db));
    this.appliedLoudnessTrimDb = Number.isFinite(clamped) ? clamped : 0;
    this.masterGraph?.setLoudnessTrimDb(this.appliedLoudnessTrimDb);
  }
  public setTrackState(trackIdx: number, state: Partial<TrackState>): void {
    const before =
      state.mute !== undefined || state.solo !== undefined ? this.audibilitySnapshot() : null;
    if (!this.trackStates[trackIdx]) {
      this.trackStates[trackIdx] = { mute: false, solo: false, volume: 0.8, pan: 0, sendA: 0, sendB: 0, phaseInvert: false };
    }
    this.trackStates[trackIdx] = { ...this.trackStates[trackIdx], ...state };
    this.syncTrackGains();
    if (before) this.revoiceStepsThatBecameAudible(before);
  }
  public getTrackState(trackIdx: number): TrackState | undefined {
    return this.trackStates[trackIdx];
  }
  public getTrackStates(): TrackState[] {
    return [...this.trackStates];
  }
  public setMetronome(enabled: boolean): void {
    this.isMetronome = enabled;
  }
  public getMetronome(): boolean {
    return this.isMetronome;
  }
  public setCountIn(enabled: boolean): void {
    this.isCountIn = enabled;
  }
  public getCountIn(): boolean {
    return this.isCountIn;
  }
  public setLoopRange(range: [number, number] | null): void {
    if (range && range[0] < range[1]) {
      this.loopRange = range;
    } else {
      this.loopRange = null;
    }
  }
  public getLoopRange(): [number, number] | null {
    return this.loopRange;
  }
  public setPreviewScope(scope: { trackIdx: number; fromStep: number; toStep: number } | null): void {
    if (!scope) {
      this.previewScope = null;
      return;
    }
    const from = Math.max(0, Math.floor(scope.fromStep));
    const to = Math.floor(scope.toStep);
    const trackIdx = Math.floor(scope.trackIdx);
    const trackCount = this.pattern?.tracks?.length ?? 0;
    if (!(to > from) || trackIdx < 0 || (trackCount > 0 && trackIdx >= trackCount)) {
      this.previewScope = null;
      return;
    }
    this.previewScope = { trackIdx, fromStep: from, toStep: to };
  }
  public getPreviewScope(): { trackIdx: number; fromStep: number; toStep: number } | null {
    return this.previewScope ? { ...this.previewScope } : null;
  }
  public playScoped(scope: { trackIdx: number; fromStep: number; toStep: number }): boolean {
    this.setPreviewScope(scope);
    if (!this.previewScope) return false;
    void this.play({ keepPreviewScope: true });
    return true;
  }
  public setDrumsOnly(enabled: boolean): void {
    const before = this.audibilitySnapshot();
    this.isDrumsOnly = enabled;
    this.syncTrackGains();
    this.revoiceStepsThatBecameAudible(before);
  }
  public getDrumsOnly(): boolean {
    return this.isDrumsOnly;
  }
  public static calculateTapTempo(taps: number[]): number {
    if (taps.length < 2) return 120;
    const intervals: number[] = [];
    for (let i = 1; i < taps.length; i++) {
      intervals.push(taps[i] - taps[i - 1]);
    }
    const avg = intervals.reduce((a, b) => a + b, 0) / intervals.length;
    if (avg <= 0) return 120;
    const bpm = Math.round(60000 / avg);
    return Math.max(40, Math.min(240, bpm));
  }
  private playMetronome(time: number, isDownbeat: boolean): void {
    if (!this.ctx || !this.masterGain) return;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = "triangle";
    osc.frequency.setValueAtTime(isDownbeat ? 1200 : 800, time);
    gain.gain.setValueAtTime(0.5, time);
    gain.gain.exponentialRampToValueAtTime(0.0001, time + 0.04);
    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start(time);
    osc.stop(time + 0.05);
    this.registerVoice(osc, gain, time + 0.05);
  }
  private registerVoice(source: AudioScheduledSourceNode, gain: GainNode, stopTime: number): void {
    this.voiceRegistry.register(source, gain, stopTime);
  }
  public panic(): void {
    this.voiceRegistry.panic();
    this.gs1Pool?.releaseAll();
    this.openHiHatVoices = [];
  }
  public primeAudioContext(): AudioContextState | null {
    const ctx = this.initAudioContext();
    if (!ctx) return null;
    try {
      initIosAudioUnlock(ctx).unlock();
    } catch {
      /* the unlocker is a best-effort iOS path */
    }
    if (ctx.state === "suspended") void ctx.resume().catch(() => undefined);
    return ctx.state;
  }
  public async probeLiveGs1(): Promise<"usable" | "silent" | "unmeasured"> {
    if (!this.ctx || !this.gs1Enabled) return "unmeasured";
    const ctx = this.ctx;
    const verdict = await ensureLiveGs1Capability(ctx, { createHost: () => createGs1Host({ context: ctx }) });
    if (verdict === "silent" && this.gs1Enabled) {
      // eslint-disable-next-line no-console
      console.warn("[gs1] this browser renders the synth engine silent (measured, not guessed) — voicing chords/lead natively");
      this.setGs1Enabled(false);
    }
    return verdict;
  }
  public get audioContext(): AudioContext | null {
    return this.ctx;
  }
  public get musicDestination(): AudioNode | null {
    return this.masterGraph ? this.masterGraph.musicBusInput : this.masterGain;
  }
  public async play(options: { keepPreviewScope?: boolean } = {}): Promise<void> {
    if (this.ctx && this.gs1Enabled && gs1Capability() === undefined) {
      void this.probeLiveGs1().catch(() => undefined);
    }
    const scoped = options.keepPreviewScope ? this.previewScope : null;
    if (!options.keepPreviewScope) this.previewScope = null;
    if (!this.ctx) {
      this.initAudioContext();
    }
    initIosAudioUnlock(this.ctx).unlock();
    if (this.ctx && this.ctx.state === "suspended") {
      await this.ctx.resume();
    }
    if (this.isPlaying) return;
    this.isPlaying = true;
    if (this.onPlayCallback) {
      this.onPlayCallback();
    }
    ecosystemBus.publishClockStart(this.bpm);
    const resumeFrom = scoped ? scoped.fromStep : this.resumeStep;
    this.resumeStep = null;
    this.currentStep = resumeFrom === null
      ? this.loopRange && this.loopRange[0] >= 0
        ? this.loopRange[0]
        : 0
      :
        Math.max(0, Math.min(resumeFrom, Math.max(0, this.totalSteps - 1)));
    const now = this.ctx ? this.ctx.currentTime : 0;
    const requestedCompensationSec = this.latencyCompensationMs > 0
      ? this.latencyCompensationMs / 1000
      : this.getMasterLimiterLatencySeconds();
    const compensationSec = Math.max(0, Math.min(requestedCompensationSec, 0.035));
    if (this.isCountIn) {
      const beatSec = 60.0 / this.bpm;
      for (let b = 0; b < 4; b++) {
        this.playMetronome(now + 0.035 - compensationSec + b * beatSec, b === 0);
      }
      this.nextStepTime = now + 0.035 - compensationSec + 4 * beatSec;
    } else {
      this.nextStepTime = now + 0.035 - compensationSec;
    }
    this.stepQueue = [];
    this.scheduledWindow = [];
    this.lastReportedStep = -1;
    if (this.masterGain && this.ctx) {
      const effective = this.hearingProtection
        ? Math.min(this.maxVolumeLimit, this.currentMasterVolume)
        : this.currentMasterVolume;
      const t = this.ctx.currentTime;
      this.masterGain.gain.cancelScheduledValues(t);
      this.masterGain.gain.setValueAtTime(0.001, t);
      this.masterGain.gain.exponentialRampToValueAtTime(Math.max(0.001, effective), t + 0.035);
    }
    this.schedulerLoop();
    this.startScheduler();
    this.startPlayheadSync();
  }
  public pause(): void {
    this.resumeStep = this.currentStep;
    this.isPlaying = false;
    ecosystemBus.publishClockStop();
    this.stopScheduler();
    this.stopPlayheadSync();
    this.panic();
    if (this.onStopCallback) {
      this.onStopCallback();
    }
  }
  public stop(): void {
    this.resumeStep = null;
    this.isPlaying = false;
    ecosystemBus.publishClockStop();
    this.stopScheduler();
    this.stopPlayheadSync();
    this.panic();
    this.currentStep = 0;
    this.lastReportedStep = -1;
    this.stepQueue = [];
    this.scheduledWindow = [];
    if (this.onStopCallback) {
      this.onStopCallback();
    }
  }
  public setOnStep(cb: (info: StepCallbackInfo) => void): void {
    this.onStepCallback = cb;
  }
  public setOnPlay(cb: () => void): void {
    this.onPlayCallback = cb;
  }
  public setOnStop(cb: () => void): void {
    this.onStopCallback = cb;
  }
  public getIsPlaying(): boolean {
    return this.isPlaying;
  }
  public getAnalyser(): AnalyserNode | null {
    return this.analyser;
  }
  public getMasterAnalyser(): AnalyserNode | null {
    return this.masterAnalyser || this.analyser;
  }
  public getCaptureTap(): AudioNode | null {
    return this.masterAnalyser || this.masterGain;
  }
  public getStereoAnalysers(): { left: AnalyserNode | null; right: AnalyserNode | null } {
    return { left: this.analyserL || this.analyser, right: this.analyserR || this.analyser };
  }
  public getAudioContext(): AudioContext | null {
    return this.ctx;
  }
  public isAudioBlocked(): boolean {
    return !this.ctx || this.ctx.state !== "running";
  }
  public getCurrentStep(): number {
    return this.currentStep;
  }
  public seek(step: number): number {
    const requested = Math.max(0, Math.round(Number.isFinite(step) ? step : 0));
    const limit = this.pattern === null ? Number.POSITIVE_INFINITY : Math.max(0, this.totalSteps - 1);
    const target = Math.min(requested, limit);
    this.currentStep = target;
    this.resumeStep = target;
    this.lastReportedStep = -1;
    this.stepQueue = [];
    this.scheduledWindow = [];
    return target;
  }
  public canReturnToStart(): boolean {
    return this.isPlaying || this.resumeStep !== null;
  }
  public getSchedulerHealth(): { droppedSteps: number; schedulingErrors: number; queuedSteps: number } {
    return { droppedSteps: this.droppedStepCount, schedulingErrors: this.schedulingErrorCount, queuedSteps: this.stepQueue.length };
  }
  private startScheduler(): void {
    if (this.scheduleTimerId) {
      clearInterval(this.scheduleTimerId);
      this.scheduleTimerId = null;
    }
    const rate = this.ctx ? this.ctx.sampleRate : 44100;
    this.workletClock.start(this.lookaheadMs, rate);
    this.scheduleTimerId = setInterval(() => {
      if (this.isPlaying && performance.now() - this.lastSchedulerTickMs >= 100) this.schedulerLoop();
    }, 40);
  }
  private stopScheduler(): void {
    this.workletClock.stop();
    if (this.scheduleTimerId) {
      clearInterval(this.scheduleTimerId);
      this.scheduleTimerId = null;
    }
  }
  private startPlayheadSync(): void {
    const sync = () => {
      if (!this.isPlaying || !this.ctx) return;
      if (typeof document !== "undefined" && document.hidden) {
        this.stepQueue.length = 0;
        if (typeof requestAnimationFrame !== "undefined") {
          this.rafId = requestAnimationFrame(sync);
        }
        return;
      }
      const now = this.ctx.currentTime;
      const visualLeadSec = visualLeadSeconds({
        outputLatencySec: this.getOutputLatency() / 1000,
        limiterLatencySec: this.getMasterLimiterLatencySeconds(),
        compensationMs: this.latencyCompensationMs,
        stepDur: this.getStepDuration(),
      });
      let latestStep = -1;
      let latestTime = 0;
      while (this.stepQueue.length > 0 && this.stepQueue[0].time <= now + visualLeadSec) {
        const item = this.stepQueue.shift()!;
        latestStep = item.step;
        latestTime = item.time;
        if (item.activeTracks.length > 0 && this.onTrackTriggerCallback) {
          this.onTrackTriggerCallback(item.activeTracks);
        }
      }
      if (latestStep !== -1 && latestStep !== this.lastReportedStep) {
        this.lastReportedStep = latestStep;
        if (this.onStepCallback) {
          this.onStepCallback({ step: latestStep, time: latestTime });
        }
      }
      if (typeof requestAnimationFrame !== "undefined") {
        this.rafId = requestAnimationFrame(sync);
      }
    };
    if (typeof requestAnimationFrame !== "undefined") {
      this.rafId = requestAnimationFrame(sync);
    }
  }
  private stopPlayheadSync(): void {
    if (this.rafId !== null && typeof cancelAnimationFrame !== "undefined") {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
  }
  public setOnTrackTrigger(callback?: (trackIndices: number[]) => void): void {
    this.onTrackTriggerCallback = callback;
  }
  private schedulerLoop(): void {
    if (!this.ctx || !this.isPlaying || !this.pattern) return;
    this.lastSchedulerTickMs = performance.now();
    const stepDur = this.getStepDuration();
    const preview = this.previewScope;
    const stepsCount = preview
      ? Math.max(1, preview.toStep - preview.fromStep)
      : this.totalSteps > 0
        ? this.totalSteps
        : 16;
    const rangeStart = preview ? preview.fromStep : null;
    const now = this.ctx.currentTime;
    const catchUp = computeCatchUp({ currentStep: this.currentStep, nextStepTime: this.nextStepTime, now, stepDur, stepsCount, loopRange: this.loopRange });
    if (catchUp.droppedSteps > 0) {
      this.currentStep = catchUp.currentStep;
      this.nextStepTime = catchUp.nextStepTime;
      this.droppedStepCount += catchUp.droppedSteps;
      if (this.onDroppedStepsCallback) {
        this.onDroppedStepsCallback(catchUp.droppedSteps);
      }
    }
    while (this.nextStepTime < this.ctx.currentTime + this.scheduleAheadSec) {
      let step = this.currentStep;
      if (rangeStart !== null) {
        const lEnd = rangeStart + stepsCount;
        if (step < rangeStart || step >= lEnd) {
          step = rangeStart;
          this.currentStep = rangeStart;
        }
      } else if (this.loopRange) {
        const [lStart, lEnd] = this.loopRange;
        if (step < lStart || step >= lEnd) {
          step = lStart;
          this.currentStep = lStart;
          this.onLoopWrap?.(this.nextStepTime);
        }
      }
      const swingOffset = swingOffsetSeconds(step, this.swing, stepDur);
      const latencyOffset = this.latencyCompensationMs / 1000;
      const actualStepTime = Math.max(this.ctx.currentTime, this.nextStepTime + swingOffset + latencyOffset);
      try {
        if (this.isMetronome) {
          const isDownbeat = (step % 4 === 0);
          this.playMetronome(actualStepTime, isDownbeat);
        }
        const silenced = new Set<number>();
        const activeTracks = this.scheduleStep(step, actualStepTime, stepDur, silenced);
        this.scheduledWindow.push({ step, time: actualStepTime, stepDur, silenced });
        this.stepQueue.push({ step, time: actualStepTime, activeTracks });
        if (this.stepQueue.length > AudioEngine.MAX_STEP_QUEUE) {
          this.stepQueue.splice(0, this.stepQueue.length - AudioEngine.MAX_STEP_QUEUE);
        }
      } catch (err) {
        this.schedulingErrorCount += 1;
        if (this.schedulingErrorCount <= 5) {
          console.warn(`[AudioEngine] step ${step} failed to schedule; continuing transport`, err);
        }
      }
      this.nextStepTime += stepDur;
      if (rangeStart !== null) {
        this.currentStep = rangeStart + ((this.currentStep - rangeStart + 1) % stepsCount);
      } else if (this.loopRange) {
        const [lStart, lEnd] = this.loopRange;
        const loopLen = Math.max(1, lEnd - lStart);
        this.currentStep = lStart + ((this.currentStep - lStart + 1) % loopLen);
      } else {
        this.currentStep = (this.currentStep + 1) % stepsCount;
      }
    }
    this.pruneScheduledWindow();
  }
  private scheduleStep(
    step: number,
    time: number,
    stepDur: number,
    silenced?: Set<number>
  ): number[] {
    const activeTracks: number[] = [];
    if (!this.pattern || !this.ctx) return activeTracks;
    const ctx = this.ctx;
    const anySolo = this.trackStates.some((t) => t.solo);
    this.pattern.tracks.forEach((track, trackIdx) => {
      if (this.scheduleTrackStep(track, trackIdx, step, time, stepDur, ctx, anySolo, silenced)) {
        activeTracks.push(trackIdx);
      }
    });
    return activeTracks;
  }
  private isTrackAudible(track: SequencerTrack | undefined, trackIdx: number, anySolo: boolean): boolean {
    const state = this.trackStates[trackIdx];
    if (state?.mute) return false;
    if (anySolo && !state?.solo) return false;
    if (this.isDrumsOnly) {
      const isDrum = track ? isDrumTrack(track, trackIdx) : trackIdx < 4;
      if (!isDrum) return false;
    }
    return true;
  }
  private scheduleTrackStep(
    track: SequencerTrack,
    trackIdx: number,
    step: number,
    time: number,
    stepDur: number,
    ctx: AudioContext,
    anySolo: boolean,
    silenced?: Set<number>
  ): boolean {
    if (!this.isTrackAudible(track, trackIdx, anySolo)) {
      silenced?.add(trackIdx);
      return false;
    }
    if (this.previewScope && trackIdx !== this.previewScope.trackIdx) return false;
    const trackLen = (track.trackLength && track.trackLength > 0)
      ? track.trackLength
      : (track.steps ? track.steps.length : 16);
    const stepIdx = trackLen > 0 ? step % trackLen : step;
    const stepVal = track.steps ? track.steps[stepIdx] : 0;
    const isStepActive = stepVal > 0;
    if (!isStepActive) return false;
    const strip = this.trackStrips[trackIdx];
    const automated: Array<[number[] | undefined, AudioParam | undefined, number, number]> = [
      [track.volumeByStep, strip?.gain.gain, 0, 2],
      [track.panByStep, strip?.panner?.pan, -1, 1],
      [this.dryMode ? undefined : track.sendAByStep, strip?.sendA.gain, 0, 1],
      [this.dryMode ? undefined : track.sendBByStep, strip?.sendB.gain, 0, 1],
    ];
    for (const [values, param, min, max] of automated) {
      const value = values?.[stepIdx];
      if (typeof value !== "number" || !Number.isFinite(value) || !param?.setValueAtTime) continue;
      try {
        param.setValueAtTime(Math.max(min, Math.min(max, value)), time);
      } catch {
        /* a parameter that cannot schedule must not fail the step */
      }
    }
    if (!this.dryMode) {
      for (const [name, values] of Object.entries(track.insertByStep ?? {})) {
        const value = values[stepIdx];
        if (typeof value !== "number" || !Number.isFinite(value)) continue;
        strip?.insert.scheduleInsertParam(name, value, time);
      }
    }
    const prob = (track.probability && track.probability[stepIdx] !== undefined)
      ? track.probability[stepIdx]
      : 100;
    if (prob < 100 && Math.random() * 100 > prob) {
      return false;
    }
    const velVal = track.velocity && track.velocity[stepIdx] !== undefined ? track.velocity[stepIdx] : 100;
    const normalizedVel = velVal / 127;
    const pitchVal = track.pitch && track.pitch[stepIdx] !== undefined && track.pitch[stepIdx] !== null ? track.pitch[stepIdx]! : 0;
    const gateVal = (track.gate && track.gate[stepIdx] !== undefined) ? track.gate[stepIdx] : 0.8;
    const trackSwingOffset = (track.swing !== undefined ? track.swing / 100 : 0);
    const effSwing = Math.max(0, Math.min(0.75, this.swing + trackSwingOffset));
    const trackStepTime = (swingMovesStep(step) && effSwing !== this.swing)
      ? Math.max(ctx.currentTime, this.nextStepTime + (effSwing * 0.5) * stepDur + this.latencyCompensationMs / 1000)
      : time;
    const isHatTriplet = (track.track_id === "hihat" || track.name.toLowerCase().includes("hat")) && stepVal === 3;
    const ratchet = resolveRatchet(track.ratchet ? track.ratchet[stepIdx] : undefined, isHatTriplet);
    if (this.sampledLaneIndexes.has(trackIdx)) return true;
    if (ratchet > 1) {
      const subDur = stepDur / ratchet;
      for (let r = 0; r < ratchet; r++) {
        const subTime = trackStepTime + r * subDur;
        const subVel = normalizedVel * ratchetVelocityScale(r, ratchet);
        this.triggerInstrument(trackIdx, track.name, subTime, subVel, pitchVal, stepVal, subDur, gateVal, false, noisePositionFor(trackIdx, stepIdx, r), stepIdx);
      }
    } else {
      this.triggerInstrument(trackIdx, track.name, trackStepTime, normalizedVel, pitchVal, stepVal, stepDur, gateVal, false, noisePositionFor(trackIdx, stepIdx), stepIdx);
    }
    return true;
  }
  private audibilitySnapshot(): boolean[] {
    const anySolo = this.trackStates.some((t) => t.solo);
    return this.trackStates.map((_, idx) => this.isTrackAudible(this.pattern?.tracks?.[idx], idx, anySolo));
  }
  private revoiceStepsThatBecameAudible(before: readonly boolean[]): void {
    if (!this.ctx || !this.isPlaying || this.scheduledWindow.length === 0) return;
    const anySolo = this.trackStates.some((t) => t.solo);
    const now = this.ctx.currentTime;
    for (const entry of this.scheduledWindow) {
      if (entry.time <= now || entry.silenced.size === 0) continue;
      for (const trackIdx of [...entry.silenced]) {
        if (before[trackIdx] !== false) continue;
        const track = this.pattern?.tracks?.[trackIdx];
        if (!track) {
          entry.silenced.delete(trackIdx);
          continue;
        }
        if (!this.isTrackAudible(track, trackIdx, anySolo)) continue;
        const active = this.scheduleTrackStep(track, trackIdx, entry.step, entry.time, entry.stepDur, this.ctx, anySolo);
        entry.silenced.delete(trackIdx);
        if (active) {
          const queued = this.stepQueue.find((item) => item.step === entry.step && item.time === entry.time);
          if (queued && !queued.activeTracks.includes(trackIdx)) queued.activeTracks.push(trackIdx);
        }
      }
    }
    this.pruneScheduledWindow();
  }
  private pruneScheduledWindow(): void {
    const now = this.ctx ? this.ctx.currentTime : 0;
    while (this.scheduledWindow.length > 0 && this.scheduledWindow[0].time <= now) {
      this.scheduledWindow.shift();
    }
    if (this.scheduledWindow.length > AudioEngine.MAX_SCHEDULED_WINDOW) {
      this.scheduledWindow.splice(0, this.scheduledWindow.length - AudioEngine.MAX_SCHEDULED_WINDOW);
    }
  }
  public static midiToFreq(midiNote: number | null | undefined, fallbackNote = 60): number {
    const note = (midiNote !== undefined && midiNote !== null && midiNote > 0) ? midiNote : fallbackNote;
    return 440 * Math.pow(2, (note - 69) / 12);
  }
  public triggerNote(
    trackIdx: number,
    trackName: string,
    velocity = 0.8,
    pitch: number | null = 0,
    stepVal = 1,
    gateVal = 0.8,
    stepIdx = -1,
    _instrumentOverride?: string
  ): void {
    if (!this.ctx) this.initAudioContext();
    if (!this.ctx) return;
    initIosAudioUnlock(this.ctx).unlock();
    if (this.ctx.state === "suspended") this.ctx.resume();
    const stepDur = this.getStepDuration();
    const trackId = (this.pattern?.tracks[trackIdx]?.track_id || "").toLowerCase();
    const lowerName = trackName.toLowerCase();
    const defaultPitch =
      trackId === "bass" || lowerName.includes("bass")
        ? 48
        : trackId === "chords" || trackId === "chord" || lowerName.includes("chord") || lowerName.includes("pad")
        ? 60
        : trackId === "lead" || lowerName.includes("lead")
        ? 72
        : 0;
    const pitchVal = pitch !== null && pitch !== undefined && pitch > 0 ? pitch : defaultPitch;
    if (this.isPlaying && this.liveRecorder.getIsArmed()) {
      this.liveRecorder.recordTrigger(trackIdx, pitchVal, velocity, this.currentStep, this.totalSteps);
    }
    this.triggerInstrument(trackIdx, trackName, this.ctx.currentTime, velocity, pitchVal, stepVal, stepDur, gateVal, true, 0, stepIdx);
  }
  public previewChord(
    trackIdx: number,
    trackName: string,
    notes: number[],
    velocity = 0.8,
    durationSeconds?: number
  ): void {
    if (!this.ctx) this.initAudioContext();
    if (!this.ctx) return;
    initIosAudioUnlock(this.ctx).unlock();
    if (this.ctx.state === "suspended") this.ctx.resume();
    const voiced = (Array.isArray(notes) ? notes : []).filter((n) => Number.isFinite(n) && n > 0);
    if (voiced.length === 0) return;
    const stepDur = this.getStepDuration();
    const gateVal =
      durationSeconds !== undefined && stepDur > 0
        ? Math.max(0.05, durationSeconds / stepDur)
        : 0.9;
    const track = this.pattern?.tracks?.[trackIdx];
    const preset = resolveInstrumentPreset(track?.instrument, (track?.track_id || "").toLowerCase());
    const treatment = resolveChordTreatment(this.pattern?.genre_id, track?.instrument);
    const effective: ChordTreatment =
      treatment ?? { style: "triad", articulation: "block", gateScale: 1, strumSeconds: CHORD_STRUM_SEC };
    const dest = this.getTrackDestination(trackIdx);
    const start = Math.max(this.ctx.currentTime, safeTime(this.ctx.currentTime, this.ctx.currentTime));
    const dur = chordNoteDuration(stepDur, gateVal, effective);
    const voiceVel = safeVelocity(velocity) * chordVoiceGain(voiced.length);
    voiced.forEach((note, i) => {
      const voice = playPolySynthNote(this.ctx!, dest, note, chordVoiceOnset(start, i, effective), dur, voiceVel, preset);
      voice.sources.forEach((src, idx) => {
        this.registerVoice(src, voice.gains[idx] || (voice.gains[0] as GainNode), voice.stopTime);
      });
    });
    void trackName;
  }
  private triggerInstrument(
    trackIdx: number,
    trackName: string,
    time: number,
    vel: number,
    pitch: number,
    stepVal = 1,
    stepDur = 0.125,
    gateVal = 0.8,
    isAudition = false,
    noisePosition = 0,
    stepIdx = -1,
    instrumentOverride?: string
  ): void {
    if (!this.ctx) return;
    const dest = this.getTrackDestination(trackIdx);
    void isAudition;
    const safeVel = safeVelocity(vel);
    const safeStartTime = Math.max(this.ctx.currentTime, safeTime(time, this.ctx.currentTime));
    const trackId = (this.pattern?.tracks[trackIdx]?.track_id || "").toLowerCase();
    const lowerName = trackName.toLowerCase();
    const synthPreset = resolveInstrumentPreset(this.pattern?.tracks[trackIdx]?.instrument, trackId);
    if (trackId === "kick" || lowerName.includes("kick")) {
      this.playKick(dest, safeStartTime, safeVel, pitch, noisePosition);
      ecosystemBus.publishTransientHit("master", safeVel, pitch);
      this.applyKickDuckOnBass(safeStartTime, safeVel);
    } else if (trackId === "snare" || lowerName.includes("snare")) {
      const snareInstrument = instrumentOverride ?? this.pattern?.tracks[trackIdx]?.instrument;
      if (instrumentWantsPercussionVoice(snareInstrument)) {
        this.playPercussion(dest, safeStartTime, safeVel, pitch, noisePosition, snareInstrument);
      } else {
        this.playSnare(dest, safeStartTime, safeVel, pitch, noisePosition);
      }
    } else if (trackId === "hihat" || trackId === "hat" || lowerName.includes("hihat") || lowerName.includes("hat")) {
      this.playHiHat(dest, safeStartTime, safeVel, pitch, stepVal, stepDur, gateVal, noisePosition);
    } else if (trackId === "percussion" || trackId === "perc" || lowerName.includes("perc") || lowerName.includes("clap")) {
      this.playPercussion(dest, safeStartTime, safeVel, pitch, noisePosition, instrumentOverride ?? this.pattern?.tracks[trackIdx]?.instrument);
    } else if (trackId === "bass" || lowerName.includes("bass")) {
      this.playBass(dest, safeStartTime, safeVel, pitch, stepDur, gateVal, synthPreset, stepIdx, trackIdx);
    } else if (trackId === "chords" || trackId === "chord" || lowerName.includes("chord") || lowerName.includes("pad")) {
      const chordTreatment = resolveChordTreatment(this.pattern?.genre_id, this.pattern?.tracks[trackIdx]?.instrument);
      const effectivePitch = pitch > 0 ? pitch : (this.pattern?.tracks[trackIdx]?.pitch?.find((p) => (p ?? 0) > 0) ?? 60);
      this.playChord(
        dest,
        safeStartTime,
        safeVel,
        effectivePitch,
        stepDur,
        gateVal,
        synthPreset,
        chordTreatment,
        trackIdx,
        stepIdx,
        chordNotesForStep(this.pattern?.tracks[trackIdx], stepIdx, effectivePitch, this.pattern?.scale, { style: chordTreatment.style })
      );
    } else if (trackId === "lead" || lowerName.includes("lead")) {
      this.playLead(dest, safeStartTime, safeVel, pitch, stepDur, gateVal, synthPreset, trackIdx, stepIdx);
    } else if (trackId === "fx" || lowerName.includes("fx")) {
      this.playFX(dest, safeStartTime, safeVel, pitch, stepDur, gateVal, synthPreset, stepIdx, trackIdx);
    } else {
      this.playPercussion(dest, safeStartTime, safeVel, pitch, noisePosition, this.pattern?.tracks[trackIdx]?.instrument);
    }
  }
  public setDrumKit(kit: DrumKitType): void {
    this.drumKit = kit;
  }
  public getDrumKit(): DrumKitType {
    return this.drumKit;
  }
  public getMasterFxRack(): EffectsRack | null {
    return this.masterFxRack;
  }
  public setMasterFilter(enabled: boolean, cutoff: number, q: number, type?: BiquadFilterType): void {
    if (this.masterFxRack) this.masterFxRack.setFilter(enabled, cutoff, q, type);
  }
  public setMasterSaturation(enabled: boolean, drive: number): void {
    if (this.masterFxRack) this.masterFxRack.setSaturation(enabled, drive);
  }
  public setMasterChorus(enabled: boolean, mix: number, rate?: number): void {
    if (this.masterFxRack) this.masterFxRack.setChorus(enabled, mix, rate);
  }
  public setMasterBitcrusher(enabled: boolean, bitDepth: number): void {
    if (this.masterFxRack) this.masterFxRack.setBitcrusher(enabled, bitDepth);
  }
  public getLiveRecorder(): LiveRecorder {
    return this.liveRecorder;
  }
  public setRecordArmed(armed: boolean): void {
    this.liveRecorder.setArmed(armed);
  }
  public getIsRecordArmed(): boolean {
    return this.liveRecorder.getIsArmed();
  }
  public auditionTrack(track: string | number, velocity = 1, instrument?: string): boolean {
    if (!this.ctx || !this.pattern?.tracks?.length) return false;
    const index =
      typeof track === "number"
        ? track
        : this.pattern.tracks.findIndex(
            (item) => (item.track_id || "").toLowerCase() === String(track).toLowerCase()
          );
    const patternTrack = this.pattern.tracks[index];
    if (!patternTrack) return false;
    const trackName = patternTrack.name || patternTrack.track_id || "";
    this.triggerInstrument(
      index,
      trackName,
      this.ctx.currentTime,
      velocity,
      patternTrack.pitch?.find((value) => (value ?? 0) > 0) ?? 0,
      1,
      this.getStepDuration(),
      0.8,
      false,
      this.auditionNoiseCursor++ % 16,
      -1,
      instrument
    );
    return true;
  }
  private playKick(dest: AudioNode, time: number, vel: number, pitchOffset: number, noisePosition = 0): void {
    if (!this.ctx) return;
    const voice = synthesizeKick(this.ctx, dest, time, vel, pitchOffset, this.drumKit, this.noiseBuffer, noisePosition);
    voice.sources.forEach((src, idx) => {
      this.registerVoice(src, voice.gains[idx] || (voice.gains[0] as GainNode), voice.stopTime);
    });
  }
  private applyKickDuckOnBass(time: number, vel: number): void {
    if (!this.pattern?.tracks) return;
    const shape = resolveKickDuckShape(this.pattern.genre_id, vel);
    this.pattern.tracks.forEach((track, idx) => {
      const tid = (track.track_id || "").toLowerCase();
      const tname = (track.name || "").toLowerCase();
      if (tid === "bass" || tname.includes("bass")) {
        const strip = this.trackStrips[idx];
        if (strip?.duckGain) {
          try {
            scheduleKickDuck(strip.duckGain.gain, time, shape);
          } catch {
            // AudioParam scheduling guard
          }
        }
      }
    });
  }
  private playSnare(dest: AudioNode, time: number, vel: number, pitchOffset: number, noisePosition = 0): void {
    if (!this.ctx) return;
    const voice = synthesizeSnare(this.ctx, dest, time, vel, pitchOffset, this.drumKit, this.noiseBuffer, noisePosition);
    voice.sources.forEach((src, idx) => {
      this.registerVoice(src, voice.gains[idx] || (voice.gains[0] as GainNode), voice.stopTime);
    });
  }
  private playHiHat(dest: AudioNode, time: number, vel: number, pitchOffset: number, stepVal = 1, stepDur = 0.125, gateVal = 0.8, noisePosition = 0): void {
    if (!this.ctx) return;
    if (stepVal === 1 || stepVal === 3) {
      for (const openHat of this.openHiHatVoices) {
        if (openHat.stopTime > time) {
          for (const gNode of openHat.gains) {
            try {
              const g = gNode.gain;
              const anchor = openHat.envelope
                ? Math.max(0.0001, drumEnvelopeLevelAt(openHat.envelope, time))
                : Math.max(0.0001, g.value);
              g.cancelScheduledValues(time);
              g.setValueAtTime(anchor, time);
              g.exponentialRampToValueAtTime(0.0001, time + 0.003);
            } catch {
              // AudioParam scheduling guard
            }
          }
        }
      }
      this.openHiHatVoices = this.openHiHatVoices.filter((v) => v.stopTime > time);
    }
    const voice = synthesizeHiHat(this.ctx, dest, time, vel, pitchOffset, this.drumKit, stepVal, stepDur, gateVal, this.noiseBuffer, noisePosition);
    voice.sources.forEach((src, idx) => {
      this.registerVoice(src, voice.gains[idx] || (voice.gains[0] as GainNode), voice.stopTime);
    });
    if (stepVal === 2 && voice.gains.length > 0) {
      this.openHiHatVoices.push({ gains: voice.gains, stopTime: voice.stopTime, envelope: voice.envelope });
      if (this.openHiHatVoices.length > 16) {
        this.openHiHatVoices.shift();
      }
    }
  }
  private playPercussion(
    dest: AudioNode,
    time: number,
    vel: number,
    pitchOffset: number,
    noisePosition = 0,
    instrument?: string | null
  ): void {
    if (!this.ctx) return;
    const voice = synthesizePercussion(this.ctx, dest, time, vel, pitchOffset, this.drumKit, this.noiseBuffer, noisePosition, instrument);
    voice.sources.forEach((src, idx) => {
      this.registerVoice(src, voice.gains[idx] || (voice.gains[0] as GainNode), voice.stopTime);
    });
  }
  private playBass(
    dest: AudioNode,
    time: number,
    vel: number,
    pitchOffset: number,
    stepDur = 0.125,
    gateVal = 0.8,
    preset: SynthPreset = DEFAULT_SYNTH_PRESETS.acidBass,
    step = 0,
    trackIdx = 0
  ): void {
    if (!this.ctx) return;
    const midi = pitchOffset > 0 ? pitchOffset : 36;
    const dur = stepDur * gateVal;
    const voice = playPolySynthNote(this.ctx, dest, midi, time, dur, vel, preset, polyVoiceVariation(this.variationSeed, trackIdx ?? 0, step));
    voice.sources.forEach((src, idx) => {
      this.registerVoice(src, voice.gains[idx] || (voice.gains[0] as GainNode), voice.stopTime);
    });
  }
  private playChord(
    dest: AudioNode,
    time: number,
    vel: number,
    pitchOffset: number,
    stepDur = 0.125,
    gateVal = 0.8,
    preset: SynthPreset = DEFAULT_SYNTH_PRESETS.warmPad,
    treatment?: ChordTreatment,
    trackIdx?: number,
    step = 0,
    storedNotes?: number[]
  ): void {
    if (!this.ctx) return;
    const midi = pitchOffset > 0 ? pitchOffset : 60;
    const notes =
      storedNotes && storedNotes.length > 0
        ? storedNotes
        : chordVoicingForStep(midi, this.pattern?.scale, treatment ? { style: treatment.style } : {});
    if (trackIdx !== undefined && this.gs1Pool) {
      const effective: ChordTreatment =
        treatment ?? { style: "triad", articulation: "block", gateScale: 1, strumSeconds: CHORD_STRUM_SEC };
      const gs1Notes = notes.map((note, i) => ({
        note,
        ...(() => {
          const variation = polyVoiceVariation(this.variationSeed, trackIdx ?? 0, step, i);
          return variation ? { cents: variation.detuneCents } : {};
        })(),
        time: chordVoiceOnset(time, i, effective),
        duration: chordNoteDuration(stepDur, gateVal, effective),
        velocity: vel * chordVoiceGain(notes.length),
      }));
      const gs1Dest = this.getTrackDestination(trackIdx);
      if (
        this.gs1Pool.tryPlay(
          trackIdx,
          "chords",
          this.pattern?.tracks[trackIdx]?.instrument,
          gs1Notes,
          gs1Dest,
          this.pattern?.tracks[trackIdx]?.gs1Patch,
          this.pattern?.tracks[trackIdx]?.gs1PatchOverrides
        )
      ) {
        return;
      }
    }
    const effective: ChordTreatment =
      treatment ?? { style: "triad", articulation: "block", gateScale: 1, strumSeconds: CHORD_STRUM_SEC };
    const dur = soundingDuration(chordNoteDuration(stepDur, gateVal, effective), preset.adsr.attack);
    const voiceVel = vel * chordVoiceGain(notes.length);
    notes.forEach((note, i) => {
      const noteTime = chordVoiceOnset(time, i, effective);
      const voice = playPolySynthNote(this.ctx!, dest, note, noteTime, dur, voiceVel, preset, polyVoiceVariation(this.variationSeed, trackIdx ?? 0, step, i));
      voice.sources.forEach((src, idx) => {
        this.registerVoice(src, voice.gains[idx] || (voice.gains[0] as GainNode), voice.stopTime);
      });
    });
  }
  private playLead(
    dest: AudioNode,
    time: number,
    vel: number,
    pitchOffset: number,
    stepDur = 0.125,
    gateVal = 0.8,
    preset: SynthPreset = DEFAULT_SYNTH_PRESETS.analogLead,
    trackIdx?: number,
    step = 0
  ): void {
    if (!this.ctx) return;
    const midi = pitchOffset > 0 ? pitchOffset : 72;
    const dur = soundingDuration(stepDur * gateVal * 1.5, preset.adsr.attack);
    if (trackIdx !== undefined && this.gs1Pool) {
      const instrument = this.pattern?.tracks[trackIdx]?.instrument;
      const leadVariation = polyVoiceVariation(this.variationSeed, trackIdx ?? 0, step, 0);
      if (
        this.gs1Pool.tryPlay(
          trackIdx,
          "lead",
          instrument,
          [{ note: midi, time, duration: dur, velocity: vel, ...(leadVariation ? { cents: leadVariation.detuneCents } : {}) }],
          dest,
          this.pattern?.tracks[trackIdx]?.gs1Patch,
          this.pattern?.tracks[trackIdx]?.gs1PatchOverrides
        )
      ) {
        return;
      }
    }
    const voice = playPolySynthNote(this.ctx, dest, midi, time, dur, vel, preset, polyVoiceVariation(this.variationSeed, trackIdx ?? 0, step));
    voice.sources.forEach((src, idx) => {
      this.registerVoice(src, voice.gains[idx] || (voice.gains[0] as GainNode), voice.stopTime);
    });
  }
  private playFX(
    dest: AudioNode,
    time: number,
    vel: number,
    pitchOffset: number,
    stepDur = 0.125,
    gateVal = 0.8,
    preset: SynthPreset = DEFAULT_SYNTH_PRESETS.noiseSweep,
    step = 0,
    trackIdx = 0
  ): void {
    if (!this.ctx) return;
    if (this.gs1Pool) {
      const midiFallback = pitchOffset > 0 ? pitchOffset : 60;
      if (
        this.gs1Pool.tryPlay(
          trackIdx,
          "fx",
          this.pattern?.tracks[trackIdx]?.instrument,
          [{ note: midiFallback, time, duration: stepDur * gateVal * 1.5, velocity: vel }],
          dest,
          this.pattern?.tracks[trackIdx]?.gs1Patch,
          this.pattern?.tracks[trackIdx]?.gs1PatchOverrides
        )
      ) {
        return;
      }
    }
    if (preset !== DEFAULT_SYNTH_PRESETS.noiseSweep) {
      const midi = pitchOffset > 0 ? pitchOffset : 72;
      const dur = soundingDuration(stepDur * gateVal * 1.5, preset.adsr.attack);
      const voice = playPolySynthNote(this.ctx, dest, midi, time, dur, vel, preset, polyVoiceVariation(this.variationSeed, trackIdx ?? 0, step));
      voice.sources.forEach((src, idx) => {
        this.registerVoice(src, voice.gains[idx] || (voice.gains[0] as GainNode), voice.stopTime);
      });
      return;
    }
    const osc = this.ctx.createOscillator();
    osc.type = "sawtooth";
    const startF = pitchOffset > 24
      ? AudioEngine.midiToFreq(pitchOffset, 69)
      : 880 * Math.pow(2, pitchOffset / 12);
    osc.frequency.setValueAtTime(startF, time);
    const noteDuration = Math.max(0.1, Math.min(3.0, stepDur * gateVal * 1.2));
    osc.frequency.exponentialRampToValueAtTime(90, time + noteDuration * 0.9);
    const filter = this.ctx.createBiquadFilter();
    filter.type = "bandpass";
    filter.frequency.setValueAtTime(2000, time);
    filter.frequency.exponentialRampToValueAtTime(200, time + noteDuration * 0.9);
    filter.Q.value = 5.0;
    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(vel * 0.5, time);
    gain.gain.exponentialRampToValueAtTime(0.001, time + noteDuration);
    osc.connect(filter);
    filter.connect(gain);
    gain.connect(dest);
    osc.start(time);
    osc.stop(time + noteDuration + 0.02);
    this.registerVoice(osc, gain, time + noteDuration + 0.02);
  }
  public destroy(): void {
    this.clearGs1DisposeTimer();
    this.stop();
    this.panic();
    this.cleanupUnlockListeners();
    this.workletClock.destroy();
    this.workerBridge.destroy();
    if (this.masterGraph) {
      this.masterGraph.dispose();
      this.masterGraph = null;
    }
    this.masterLimiter = null;
    this.masterFxRack = null;
    if (this.ctx && this.ctx.state !== "closed") {
      this.ctx.close().catch(() => {});
    }
    this.ctx = null;
    this.gs1Pool?.dispose();
    this.gs1Pool = null;
    this.masterGain = null;
    this.analyser = null;
    this.masterAnalyser = null;
    this.analyserL = null;
    this.analyserR = null;
  }
}
