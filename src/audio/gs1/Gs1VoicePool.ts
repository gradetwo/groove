import type { MixTrackId } from "../../data/genreMix";
import { captureRequested } from "../../platform/probeHooks";
import { createGs1Host, type Gs1Host } from "./Gs1Host";
import { GS1_POLYPHONY_CEILING, applyGs1Voice, capPlanPolyphony, isGs1RoutingEnabled, patchNeedsSample, planGs1Notes, resolveGs1Lane } from "./gs1Tracks";
import { generateTextureSample } from "./textureSample";
export interface PoolNote { note: number; time: number; duration: number; velocity: number; pan?: number; cents?: number; }
export interface Gs1VoicePoolOptions { createHost?: typeof createGs1Host; maxVoices?: number; }
interface TrackSlot {
  role: MixTrackId;
  instrument: string | null | undefined;
  host: Gs1Host | null;
  ready: boolean;
  patchKey: string | null;
  creating: Promise<void> | null;
  dest: AudioNode | null;
  sampleLoaded: boolean;
  analysis?: Record<string, number>;
}
export class Gs1VoicePool {
  private readonly slots = new Map<number, TrackSlot>();
  private readonly createHost: typeof createGs1Host;
  private readonly maxVoices: number;
  private disposed = false;
  private readonly patchProblems: string[] = [];
  private readonly reportedPatchProblems = new Set<string>();
  constructor(private readonly ctx: BaseAudioContext, options: Gs1VoicePoolOptions = {}) {
    this.createHost = options.createHost ?? createGs1Host;
    this.maxVoices = options.maxVoices ?? GS1_POLYPHONY_CEILING;
  }
  isTrackReady(trackIdx: number): boolean {
    return this.slots.get(trackIdx)?.ready === true;
  }
  async ensureTrack(
    trackIdx: number,
    role: MixTrackId,
    instrument: string | null | undefined,
    dest: AudioNode
  ): Promise<boolean> {
    if (this.disposed || !isGs1RoutingEnabled()) return false;
    const existing = this.slots.get(trackIdx);
    if (existing?.ready) {
      existing.instrument = instrument;
      return true;
    }
    if (existing) {
      existing.host?.dispose();
      this.slots.delete(trackIdx);
    }
    const slot: TrackSlot = { role, instrument, host: null, ready: false, patchKey: null, creating: null, sampleLoaded: false, dest };
    this.slots.set(trackIdx, slot);
    slot.creating = (async () => {
      try {
        const capture =
          typeof window !== "undefined" && captureRequested(window.location.search);
        if (capture) (globalThis as unknown as { __gs1CaptureEnabled?: boolean }).__gs1CaptureEnabled = true;
        const host = await this.createHost({
          context: this.ctx,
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
        const ready = await host.ready;
        if (this.disposed || this.slots.get(trackIdx) !== slot) {
          host.dispose();
          return;
        }
        host.output.connect(dest);
        slot.host = host;
        slot.ready = true;
        host.onAnalysis((analysis) => {
          if (this.slots.get(trackIdx) !== slot) return;
          slot.analysis = {
            voices: analysis.voices,
            load: Number(analysis.load?.toFixed?.(3) ?? analysis.load ?? 0),
            violations: analysis.violations,
            truePeak: Number(analysis.truePeak?.toFixed?.(4) ?? analysis.truePeak ?? 0),
            limit: Number(analysis.limit?.toFixed?.(4) ?? analysis.limit ?? 1),
            at: Date.now(),
          };
        });
        void ready;
      } catch {
        if (this.slots.get(trackIdx) === slot) this.slots.delete(trackIdx);
      }
    })();
    await slot.creating;
    return slot.ready;
  }
  private genreId: string | null = null;
  public setGenre(genreId: string | null | undefined): void {
    this.genreId = genreId ?? null;
  }
  private reportPatchProblem(trackIdx: number, problem: string): void {
    const message = `track ${trackIdx}: ${problem}`;
    if (this.reportedPatchProblems.has(message)) return;
    this.reportedPatchProblems.add(message);
    this.patchProblems.push(message);
    console.warn(`[gs1] refusing a lane's patch code — ${message}`);
  }
  status(): Array<Record<string, unknown>> {
    const out: Array<Record<string, unknown>> = [];
    for (const [trackIdx, slot] of this.slots) {
      out.push({
        trackIdx,
        role: slot.role,
        instrument: slot.instrument ?? null,
        patch: slot.patchKey,
        ready: slot.ready,
        variant: slot.host?.variant ?? null,
        hasHost: Boolean(slot.host),
        analysis: slot.analysis ?? null,
      });
    }
    if (this.patchProblems.length) out.push({ patchProblems: [...this.patchProblems] });
    return out;
  }
  tryPlay(
    trackIdx: number,
    role: MixTrackId,
    instrument: string | null | undefined,
    notes: readonly PoolNote[],
    dest: AudioNode,
    patchCode?: string,
    overrides?: unknown
  ): boolean {
    if (this.disposed || !isGs1RoutingEnabled()) return false;
    const slot = this.slots.get(trackIdx);
    if (slot?.ready && slot.host) {
      const lane = resolveGs1Lane(role, instrument, this.genreId, patchCode, overrides);
      if (lane.kind === "problem") {
        slot.instrument = instrument;
        slot.patchKey = null;
        this.reportPatchProblem(trackIdx, lane.problem);
        return false;
      }
      const plan =
        lane.kind === "voice"
          ? planGs1Notes({ role, instrument, voice: lane.voice, notes, sampleRate: this.ctx.sampleRate, latencyFrames: slot.host.scheduledNoteLatencyFrames, genreId: this.genreId })
          : null;
      if (!plan) {
        slot.instrument = instrument;
        slot.patchKey = null;
        return false;
      }
      if (slot.patchKey !== plan.patchKey) {
        applyGs1Voice(slot.host, plan);
        slot.patchKey = plan.patchKey;
        if (patchNeedsSample(plan.patch) && !slot.sampleLoaded) {
          slot.sampleLoaded = true;
          void slot.host.importSample(generateTextureSample(this.ctx.sampleRate), this.ctx.sampleRate);
        }
      }
      slot.instrument = instrument;
      const capped = capPlanPolyphony(plan, this.maxVoices);
      for (const note of capped.notes) {
        slot.host.noteOnAt(note.note, note.velocity, note.atFrame, note.pan, note.cents);
      }
      for (const note of capped.notes) {
        slot.host.noteOffAt(note.note, note.offFrame);
      }
      return true;
    }
    if (!slot || !slot.ready) {
      void this.ensureTrack(trackIdx, role, instrument, dest);
    }
    return false;
  }
  releaseAll(): void {
    for (const slot of this.slots.values()) slot.host?.allNotesOff();
  }
  dispose(): void {
    this.disposed = true;
    for (const slot of this.slots.values()) {
      try {
        slot.host?.dispose();
      } catch {
        /* best effort */
      }
    }
    this.slots.clear();
  }
}
