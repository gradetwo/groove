import { createGs1Host, type Gs1Host } from "./Gs1Host";
export type Gs1Capability = "usable" | "silent" | "unmeasured";
export const GS1_PROBE_PEAK_THRESHOLD = 1e-4;
export const GS1_PROBE_WINDOW_MS = 320;
export interface ProbeAnalyser { getFloatTimeDomainData(target: Float32Array): void; readonly fftSize: number; }
interface ReferenceDeps { measure: (analyser: ProbeAnalyser) => Promise<number>; threshold?: number; }
export interface ProbeDeps { createHost: () => Promise<Gs1Host>; analyser: ProbeAnalyser; sleep?: (ms: number) => Promise<void>; }
export async function probeGs1Output(deps: ProbeDeps): Promise<Gs1Capability> {
  const sleep = deps.sleep ?? ((ms: number) => new Promise((resolve) => setTimeout(resolve, ms)));
  let host: Gs1Host | null = null;
  try {
    host = await deps.createHost();
    await host.ready;
    host.noteOn(60, 0.9);
    const frames = new Float32Array(deps.analyser.fftSize);
    let peak = 0;
    const started = Date.now();
    let read = 0;
    while (Date.now() - started < GS1_PROBE_WINDOW_MS) {
      deps.analyser.getFloatTimeDomainData(frames);
      for (let i = 0; i < frames.length; i += 1) {
        const value = Math.abs(frames[i]);
        if (value > peak) peak = value;
      }
      read += 1;
      if (read === 2) host.noteOff(60);
      await sleep(20);
    }
    if (peak >= GS1_PROBE_PEAK_THRESHOLD) return "usable";
    return "silent";
  } catch {
    return "unmeasured";
  } finally {
    try {
      host?.dispose();
    } catch {
      /* already gone */
    }
  }
}
let cached: Gs1Capability | undefined;
export async function ensureLiveGs1Capability(
  context: BaseAudioContext,
  options: { createHost?: () => Promise<Gs1Host> } = {}
): Promise<Gs1Capability> {
  if (cached) return cached;
  const createHost = options.createHost ?? (() => createGs1Host({ context }));
  const analyser = context.createAnalyser();
  analyser.fftSize = 2048;
  const silentSink = context.createGain();
  silentSink.gain.value = 0;
  analyser.connect(silentSink);
  silentSink.connect(context.destination);
  let host: Gs1Host | undefined;
  try {
    let referencePeak = 0;
    try {
      referencePeak = await measureReferenceTone(context, analyser);
    } catch {
      cached = "unmeasured";
      return cached;
    }
    if (referencePeak < GS1_PROBE_PEAK_THRESHOLD) {
      cached = "unmeasured";
      return cached;
    }
    const verdict = await probeGs1Output({
      analyser,
      createHost: async () => {
        host = await createHost();
        host.output.connect(analyser);
        return host;
      },
    });
    cached = verdict;
    return verdict;
  } finally {
    try {
      host?.dispose();
    } catch {
      /* already gone */
    }
    try {
      analyser.disconnect();
      silentSink.disconnect();
    } catch {
      /* already gone */
    }
  }
}
async function measureReferenceTone(
  context: BaseAudioContext,
  analyser: ProbeAnalyser,
  windowMs = 150
): Promise<number> {
  const osc = context.createOscillator();
  const gain = context.createGain();
  osc.type = "triangle";
  osc.frequency.value = 220;
  gain.gain.value = 0.33;
  osc.connect(gain);
  gain.connect(analyser as unknown as AudioNode);
  const frames = new Float32Array(analyser.fftSize);
  let peak = 0;
  const read = () => {
    analyser.getFloatTimeDomainData(frames);
    for (let i = 0; i < frames.length; i += 1) {
      const value = Math.abs(frames[i]);
      if (value > peak) peak = value;
    }
  };
  try {
    osc.start();
    const started = Date.now();
    while (Date.now() - started < windowMs) {
      read();
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
  } finally {
    try {
      osc.stop();
      osc.disconnect();
      gain.disconnect();
    } catch {
      /* already gone */
    }
  }
  return peak;
}
export function gs1Capability(): Gs1Capability | undefined {
  return cached;
}
export function setGs1Capability(verdict: Gs1Capability): void {
  cached = verdict;
}
export function resetGs1Capability(): void {
  cached = undefined;
}
export async function ensureGs1Capability(options?: { createHost?: (ctx: BaseAudioContext) => Promise<Gs1Host>; createContext?: () => BaseAudioContext; }): Promise<Gs1Capability> {
  if (cached) return cached;
  const createContext =
    options?.createContext ??
    (() => {
      const Ctor = (globalThis as { AudioContext?: new () => AudioContext }).AudioContext;
      if (!Ctor) throw new Error("no AudioContext");
      return new Ctor();
    });
  const createHost = options?.createHost ?? ((ctx: BaseAudioContext) => createGs1Host({ context: ctx }));
  let ctx: BaseAudioContext | null = null;
  try {
    ctx = createContext();
    if ("state" in ctx && (ctx as AudioContext).state !== "running") {
      cached = "unmeasured";
      return cached;
    }
    const analyser = ctx.createAnalyser();
    analyser.fftSize = 1024;
    const verdict = await probeGs1Output({
      createHost: async () => {
        const host = await createHost(ctx as BaseAudioContext);
        const mute = ctx!.createGain();
        mute.gain.value = 0;
        host.output.connect(analyser);
        host.output.connect(mute);
        mute.connect(ctx!.destination);
        return host;
      },
      analyser,
    });
    cached = verdict;
    return verdict;
  } catch {
    cached = "unmeasured";
    return cached;
  } finally {
    try {
      await (ctx as AudioContext | null)?.close?.();
    } catch {
      /* already closed */
    }
  }
}
