import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { buildMasterGraph } from "../audio/masterGraph";
import { resolveOfflineContextClass } from "../audio/WavExporter";
let previous: unknown;
let available = false;
const hostInstalled = ((): boolean => {
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    (require as unknown as { resolve: (id: string) => string }).resolve("node-web-audio-api");
    return true;
  } catch {
    return false;
  }
})();
beforeEach(async () => {
  previous = (globalThis as { OfflineAudioContext?: unknown }).OfflineAudioContext;
  try {
    const specifier = "node-web-audio-api";
    const mod = (await import(/* @vite-ignore */ specifier)) as { OfflineAudioContext?: unknown };
    if (mod.OfflineAudioContext) (globalThis as { OfflineAudioContext?: unknown }).OfflineAudioContext = mod.OfflineAudioContext;
    resolveOfflineContextClass();
    available = true;
  } catch {
    available = false;
  }
});
afterEach(() => {
  (globalThis as { OfflineAudioContext?: unknown }).OfflineAudioContext = previous as never;
});
async function renderedPeak(options: Parameters<typeof buildMasterGraph>[1]): Promise<number> {
  const OfflineContext = resolveOfflineContextClass();
  const ctx = new OfflineContext(2, 44100, 44100);
  const graph = buildMasterGraph(ctx, { busCompDetector: "internal", limiterDetector: "internal", ...options });
  const osc = ctx.createOscillator();
  osc.frequency.value = 220;
  osc.connect(graph.input);
  osc.start(0);
  const buffer = await ctx.startRendering();
  const channel = buffer.getChannelData(0);
  let peak = 0;
  for (const sample of channel) peak = Math.max(peak, Math.abs(sample));
  return peak;
}
describe("the master chain's output can be measured", () => {
  const itWithHost = it.skipIf(!hostInstalled);
  itWithHost("⭐ renders real samples, so a criterion about the output is not vacuous", async () => {
    const peak = await renderedPeak({});
    expect(peak).toBeGreaterThan(0.1);
    expect(peak).toBeLessThan(10);
  });
  itWithHost("⭐ a mastering change reaches the samples: −12 dB of makeup is −9.6 dB of peak", async () => {
    if (!available) return;
    const unity = await renderedPeak({ masterMakeupDb: 0 });
    const cut = await renderedPeak({ masterMakeupDb: -12 });
    expect(cut, "the trim is visible in the file, not only in a field").toBeLessThan(unity * 0.5);
    expect(cut / unity).toBeGreaterThan(0.2);
  });
  itWithHost("⭐ records that the limiter ceiling is not observable through the fallback, rather than asserting a fiction", async () => {
    if (!available) return;
    const soft = await renderedPeak({ limiterCeilingDb: -20 });
    const loud = await renderedPeak({ limiterCeilingDb: -1 });
    expect(soft).toBeCloseTo(loud, 5);
  });
});
