import { PARAM_NAMES, type ParamId } from "../../../vendor/gs1/src/audio/params";
const DEFAULT_ASSET_BASE = "/gs1";
const workletProcessorUrl = `${DEFAULT_ASSET_BASE}/workletProcessor.js`;
const simdWasmUrl = `${DEFAULT_ASSET_BASE}/synth_core.wasm`;
const scalarWasmUrl = `${DEFAULT_ASSET_BASE}/synth_core_scalar.wasm`;
export const GS1_PROCESSOR_NAME = "gs1-synth-processor";
export const GS1_EXPECTED_ABI = 9;
export const GS1_DEFAULT_POLYPHONY = 16;
export interface Gs1Analysis {
  spectrum: Float32Array | number[];
  peakL: number;
  peakR: number;
  voices: number;
  violations: number;
  truePeak: number;
  loudness: number;
  limit: number;
  load: number;
}
export interface Gs1PolyphonyEvent { value: number; reason: string; }
export interface Gs1SampleReply { has: boolean; code: number; }
export interface Gs1HostOptions {
  context: BaseAudioContext;
  maxPolyphony?: number;
  captureEvents?: boolean;
  onEventCapture?: (capture: unknown) => void;
  processorUrl?: string;
  simdUrl?: string;
  scalarUrl?: string;
  fetchTimeoutMs?: number;
}
export interface Gs1Host {
  readonly node: AudioWorkletNode;
  readonly output: GainNode;
  readonly ready: Promise<{ abi: number; variant: "simd" | "scalar" }>;
  readonly maxPolyphony: number;
  readonly variant: "simd" | "scalar" | null;
  readonly scheduledNoteLatencyFrames: number;
  noteOn(note: number, velocity: number, pan?: number, cents?: number): void;
  noteOff(note: number): void;
  noteOnAt(note: number, velocity: number, atFrame: number, pan?: number, cents?: number): void;
  noteOffAt(note: number, atFrame: number): void;
  noteBend(note: number, semitones: number): void;
  setTuningNote(note: number, cents: number): void;
  importSample(samples: Float32Array, sampleRate: number): Promise<Gs1SampleReply>;
  clearSample(): Promise<Gs1SampleReply>;
  allNotesOff(): void;
  setParam(id: number, value: number): void;
  getParam(id: number): number | undefined;
  setPatch(values: Record<number, number>): void;
  setModRoute(index: number, src: number, dst: number, amount: number, enabled: boolean): void;
  onAnalysis(listener: (analysis: Gs1Analysis) => void): () => void;
  onPolyphony(listener: (event: Gs1PolyphonyEvent) => void): () => void;
  readonly lastAnalysis: Gs1Analysis | null;
  requestDowngrade(): void;
  dispose(): void;
}
function assertFiniteParam(id: number, value: number): void {
  if (!Number.isFinite(id) || !Number.isFinite(value)) {
    throw new Error(`[Gs1Host] refusing to write param ${id} = ${value}`);
  }
}
const coreLoadCache = new Map<string, Promise<{ bytes: ArrayBuffer; variant: "simd" | "scalar" }>>();
async function fetchCore(
  simd: boolean,
  opts: Required<Pick<Gs1HostOptions, "simdUrl" | "scalarUrl" | "fetchTimeoutMs">>
): Promise<{ bytes: ArrayBuffer; variant: "simd" | "scalar" }> {
  const wanted: "simd" | "scalar" = simd ? "simd" : "scalar";
  const cacheKey = `${wanted}|${opts.simdUrl}|${opts.scalarUrl}|${opts.fetchTimeoutMs}`;
  const cached = coreLoadCache.get(cacheKey);
  if (cached) return cached;
  const attempt = (async (): Promise<{ bytes: ArrayBuffer; variant: "simd" | "scalar" }> => {
    const load = async (url: string): Promise<ArrayBuffer> => {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), opts.fetchTimeoutMs);
      try {
        const response = await fetch(url, { signal: controller.signal });
        if (!response.ok) {
          throw new Error(`[Gs1Host] core fetch failed: HTTP ${response.status} for ${url}`);
        }
        return await response.arrayBuffer();
      } finally {
        clearTimeout(timer);
      }
    };
    let bytes = await load(wanted === "simd" ? opts.simdUrl : opts.scalarUrl);
    if (WebAssembly.validate(bytes)) return { bytes, variant: wanted };
    if (wanted === "simd") {
      bytes = await load(opts.scalarUrl);
      if (WebAssembly.validate(bytes)) return { bytes, variant: "scalar" };
    }
    throw new Error("[Gs1Host] neither the SIMD nor the scalar core validates in this browser");
  })();
  coreLoadCache.set(cacheKey, attempt);
  attempt.catch(() => {
    coreLoadCache.delete(cacheKey);
  });
  return attempt;
}
export function resetGs1CoreCache(): void {
  coreLoadCache.clear();
}
export async function createGs1Host(options: Gs1HostOptions): Promise<Gs1Host> {
  const {
    context,
    maxPolyphony = GS1_DEFAULT_POLYPHONY,
    captureEvents = false,
    onEventCapture,
    processorUrl = workletProcessorUrl,
    simdUrl = simdWasmUrl,
    scalarUrl = scalarWasmUrl,
    fetchTimeoutMs = 20000,
  } = options;
  if (!context || typeof (context as AudioContext).audioWorklet?.addModule !== "function") {
    throw new Error("[Gs1Host] the supplied context has no AudioWorklet (needs a real AudioContext)");
  }
  const { bytes, variant } = await fetchCore(true, { simdUrl, scalarUrl, fetchTimeoutMs });
  await context.audioWorklet.addModule(processorUrl);
  const node = new AudioWorkletNode(context as BaseAudioContext, GS1_PROCESSOR_NAME, {
    numberOfInputs: 0,
    numberOfOutputs: 1,
    outputChannelCount: [2],
    processorOptions: { wasmBytes: bytes, sampleRate: context.sampleRate, maxPolyphony, ...(captureEvents ? { captureEvents: true } : {}) },
  });
  const output = context.createGain();
  output.gain.value = 1;
  node.connect(output);
  const analysisListeners = new Set<(a: Gs1Analysis) => void>();
  const polyphonyListeners = new Set<(e: Gs1PolyphonyEvent) => void>();
  const written = new Map<number, number>();
  let lastAnalysis: Gs1Analysis | null = null;
  let disposed = false;
  let scheduledNoteLatencyFrames = 128;
  const ready = new Promise<{ abi: number; variant: "simd" | "scalar" }>((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new Error("[Gs1Host] the worklet did not report ready within 30 s"));
    }, 30000);
    node.port.onmessage = (event: MessageEvent) => {
      const data = event.data as Record<string, unknown> & { type?: string };
      switch (data?.type) {
        case "ready": {
          clearTimeout(timer);
          if (Number.isFinite(Number(data.scheduledNoteLatencyFrames))) {
            scheduledNoteLatencyFrames = Number(data.scheduledNoteLatencyFrames);
          }
          const abi = Number(data.abi);
          if (abi !== GS1_EXPECTED_ABI) {
            reject(
              new Error(
                `[Gs1Host] ABI mismatch: the core reports ${abi}, this adapter is written for ${GS1_EXPECTED_ABI}`
              )
            );
            return;
          }
          resolve({ abi, variant });
          break;
        }
        case "eventCapture": {
          onEventCapture?.(event.data);
          break;
        }
        case "analysis": {
          const frame: Gs1Analysis = {
            spectrum: data.spectrum as Float32Array,
            peakL: Number(data.peakL) || 0,
            peakR: Number(data.peakR) || 0,
            voices: Number(data.voices) || 0,
            violations: Number(data.violations) || 0,
            truePeak: Number(data.truePeak) || 0,
            loudness: Number(data.loudness) || 0,
            limit: Number(data.limit) || 0,
            load: Number(data.load) || 0,
          };
          lastAnalysis = frame;
          for (const listener of analysisListeners) listener(frame);
          break;
        }
        case "polyphony": {
          const value = Number(data.value) || 0;
          const reason = String(data.reason ?? "unknown");
          for (const listener of polyphonyListeners) listener({ value, reason });
          break;
        }
        case "error": {
          clearTimeout(timer);
          reject(new Error(`[Gs1Host] worklet error: ${String(data.message)}`));
          break;
        }
        case "sample": {
          const request = Number(data.request);
          const waiters = Number.isFinite(request) ? sampleWaiters.get(request) : undefined;
          if (waiters) {
            sampleWaiters.delete(request);
            waiters({ has: Boolean(data.has), code: Number(data.code ?? 0) });
          }
          break;
        }
        default:
          break;
      }
    };
  });
  const sampleWaiters = new Map<number, (reply: Gs1SampleReply) => void>();
  let nextSampleRequest = 1;
  const requestSample = (message: Record<string, unknown>): Promise<Gs1SampleReply> => {
    if (disposed) return Promise.resolve({ has: false, code: -1 });
    const request = nextSampleRequest++;
    return new Promise<Gs1SampleReply>((resolve) => {
      sampleWaiters.set(request, resolve);
      node.port.postMessage({ ...message, request });
    });
  };
  const post = (message: Record<string, unknown>) => {
    if (disposed) return;
    node.port.postMessage(message);
  };
  const setParam = (id: number, value: number) => {
    assertFiniteParam(id, value);
    const name = PARAM_NAMES[id as ParamId];
    const param = name ? node.parameters.get(name) : undefined;
    if (!param) {
      throw new Error(`[Gs1Host] no AudioParam descriptor for id ${id} (${name ?? "unmapped"})`);
    }
    param.value = value;
    written.set(id, value);
  };
  return {
    node,
    output,
    ready,
    maxPolyphony,
    variant,
    get scheduledNoteLatencyFrames() {
      return scheduledNoteLatencyFrames;
    },
    noteOn(note, velocity, pan, cents) {
      const tuning = cents === undefined ? {} : { cents };
      if (pan === undefined) post({ type: "noteOn", note, velocity, ...tuning });
      else post({ type: "noteOnPan", note, velocity, pan, ...tuning });
    },
    noteOff(note) {
      post({ type: "noteOff", note });
    },
    noteOnAt(note, velocity, atFrame, pan, cents) {
      if (!Number.isFinite(atFrame)) {
        throw new Error(`[Gs1Host] refusing to schedule a note at frame ${atFrame}`);
      }
      post({ type: "noteAt", note, velocity, atFrame: Math.round(atFrame), ...(pan === undefined ? {} : { pan }), ...(cents === undefined || !Number.isFinite(cents) ? {} : { cents }) });
    },
    importSample(samples, sampleRate) {
      if (!samples || samples.length === 0) return Promise.resolve({ has: false, code: 1 });
      return requestSample({ type: "sample", samples, sampleRate });
    },
    clearSample() {
      return requestSample({ type: "sampleClear" });
    },
    noteBend(note, semitones) {
      if (!Number.isFinite(note) || !Number.isFinite(semitones)) return;
      post({ type: "noteBend", note: Math.round(note), semitones });
    },
    setTuningNote(note, cents) {
      if (!Number.isFinite(note) || !Number.isFinite(cents)) return;
      post({ type: "tuning", note: Math.round(note), cents });
    },
    noteOffAt(note, atFrame) {
      if (!Number.isFinite(atFrame)) {
        throw new Error(`[Gs1Host] refusing to schedule a note-off at frame ${atFrame}`);
      }
      post({ type: "noteOffAt", note, atFrame: Math.round(atFrame) });
    },
    allNotesOff() {
      post({ type: "allNotesOff" });
    },
    setParam,
    getParam(id) {
      return written.get(id);
    },
    setPatch(values) {
      for (const [id, value] of Object.entries(values)) setParam(Number(id), value);
    },
    setModRoute(index, src, dst, amount, enabled) {
      post({ type: "modRoute", index, src, dst, amount, enabled });
    },
    onAnalysis(listener) {
      analysisListeners.add(listener);
      return () => analysisListeners.delete(listener);
    },
    onPolyphony(listener) {
      polyphonyListeners.add(listener);
      return () => polyphonyListeners.delete(listener);
    },
    get lastAnalysis() {
      return lastAnalysis;
    },
    requestDowngrade() {
      post({ type: "downgrade" });
    },
    dispose() {
      disposed = true;
      analysisListeners.clear();
      polyphonyListeners.clear();
      node.port.onmessage = null;
      try {
        node.disconnect();
      } catch {
        /* already detached */
      }
      try {
        output.disconnect();
      } catch {
        /* already detached */
      }
    },
  };
}
