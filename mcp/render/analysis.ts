import { readFileSync, statSync } from "node:fs";
import { decodeWav, measure, energyCurveDb } from "./worker";
const analysisCache = new Map<string, { key: string; value: Record<string, unknown> }>();
export function analyseWavFile(filePath: string, only?: { discontinuities?: boolean }): Record<string, unknown> {
  const stat = statSync(filePath);
  const served = (value: Record<string, unknown>, cached: boolean) => ({ ...value, cache: cached ? "hit" : "miss" });
  const key = `${stat.size}:${stat.mtimeMs}:${only?.discontinuities === false ? "light" : "full"}`;
  const slot = `${filePath}:${only?.discontinuities === false ? "light" : "full"}`;
  const cached = analysisCache.get(slot);
  if (cached !== undefined && cached.key === key) return served(cached.value, true);
  const value = buildAnalysis(filePath, only);
  analysisCache.set(slot, { key, value });
  return served(value, false);
}
function buildAnalysis(filePath: string, only?: { discontinuities?: boolean }): Record<string, unknown> {
  const { channels, sampleRate } = decodeWav(readFileSync(filePath));
  return {
    filePath,
    sampleRate,
    channels: channels.length,
    durationSec: channels[0].length / sampleRate,
    ...measure(channels, sampleRate, only),
    ...(() => {
      const { curve, spreadDb } = energyCurveDb(channels, sampleRate);
      return { energyCurveDb: curve, energySpreadDb: spreadDb };
    })(),
  };
}
function analysisChildEntry(): string | undefined {
  const entry = process.argv[1];
  return entry && entry.endsWith(".mjs") ? entry : undefined;
}
export async function analyseWavFileInChild(
  filePath: string,
  only?: { discontinuities?: boolean },
  signal?: AbortSignal
): Promise<Record<string, unknown> | undefined> {
  const entry = analysisChildEntry();
  if (!entry || signal?.aborted) return undefined;
  const { spawn } = await import("node:child_process");
  const { mkdtempSync, writeFileSync } = await import("node:fs");
  const { tmpdir } = await import("node:os");
  const { join } = await import("node:path");
  const jobPath = join(mkdtempSync(join(tmpdir(), "groove-analysis-")), "job.json");
  writeFileSync(jobPath, JSON.stringify({ path: filePath, ...(only === undefined ? {} : { only }) }));
  return await new Promise<Record<string, unknown> | undefined>((resolve) => {
    const child = spawn(process.execPath, [entry], { env: { ...process.env, GROOVE_ANALYSIS_JOB: jobPath }, stdio: ["ignore", "pipe", "pipe"] });
    const onAbort = () => child.kill("SIGTERM");
    signal?.addEventListener("abort", onAbort, { once: true });
    let out = "";
    child.stdout.on("data", (chunk) => {
      out += String(chunk);
    });
    child.stderr.resume();
    child.on("error", () => resolve(undefined));
    child.on("close", (code) => {
      signal?.removeEventListener("abort", onAbort);
      if (code !== 0) return resolve(undefined);
      try {
        resolve(JSON.parse(out) as Record<string, unknown>);
      } catch {
        resolve(undefined);
      }
    });
  });
}
export async function analyseWavFileIsolated(
  filePath: string,
  only?: { discontinuities?: boolean },
  signal?: AbortSignal
): Promise<Record<string, unknown>> {
  if (signal?.aborted) throw new Error("the analysis was cancelled before it started");
  const isolated = await analyseWavFileInChild(filePath, only, signal);
  if (signal?.aborted) throw new Error("the analysis was cancelled");
  if (isolated !== undefined) return { ...isolated, worker: "child" };
  return { ...analyseWavFile(filePath, only), worker: "inline" };
}
