import os from "node:os";
import path from "node:path";
import { spawn, type ChildProcess } from "node:child_process";
import { readFileSync, writeFileSync, mkdirSync, mkdtempSync, existsSync } from "node:fs";
import type { SequencerPattern } from "../../src/types/genre";
import { measureLoudness, truePeakDbChannels } from "../../src/test/helpers/loudness";
import { songSlug } from "../../src/utils/songSlug";
import { stemFilename } from "../../src/data/stemNaming";
import { fingerprintChannels } from "../../src/test/helpers/timbre";
import type { OfflineAudioLaneReport } from "../../src/audio/offlineAudioLanes";
import { isAudioLane } from "../../src/audio/offlineAudioLanes";
import { isSampledLane } from "../../src/data/sampledInstruments";
import { NAVIGATION_BUDGET_MS, RENDER_BUDGET_MS, resolveRenderBudgetMs } from "./budget";
import { createRenderProgress, runWithProgress, type ProgressReporter } from "./progress";
import { channelCorrelation, clickAnalysis, clippedSampleCount, finalPeakDb, samplePeakDb, sideToMidDb, tailRmsDb } from "../../src/audio/analysisMetrics";
export interface RenderOptions {
  format: "wav" | "mp3";
  bars?: number;
  bitrateKbps?: number;
  genreId?: string;
  sampleRate?: number;
  channels?: 1 | 2;
  loudnessTrimDb?: number;
  masterSettings?: unknown;
  effectsOverrides?: unknown;
  nameSlug?: string;
  trackPeaks?: boolean;
  outputDir?: string;
  renderTimeoutMs?: number;
  progress?: ProgressReporter;
  headless?: boolean;
  stemTrackIdx?: number;
}
export interface RenderResult {
  path: string;
  filename: string;
  bytes: number;
  durationSec: number;
  sampleRate: number;
  channels: number;
  limiterKind: string;
  truePeakDb: number;
  integratedLufs: number;
  gs1PatchProblems: string[];
  trackPeaksDb: Record<string, number>;
  audioLanes: OfflineAudioLaneReport;
  problems: string[];
  engine: "browser" | "node-web-audio-api";
}
interface RendererState {
  child: ChildProcess | null;
  browser: import("playwright").Browser | null;
  page: import("playwright").Page | null;
  port: number | null;
}
const state: RendererState = { child: null, browser: null, page: null, port: null };
function appRoot(): string {
  return process.env.GROOVE_MCP_ROOT || process.cwd();
}
export async function aFreePort(): Promise<number> {
  const forced = Number(process.env.GROOVE_MCP_PORT ?? "");
  if (Number.isFinite(forced) && forced > 0) return forced;
  const net = await import("node:net");
  return new Promise<number>((resolve, reject) => {
    const probe = net.createServer();
    probe.on("error", reject);
    probe.listen(0, "127.0.0.1", () => {
      const address = probe.address();
      const port = typeof address === "object" && address ? address.port : 0;
      probe.close(() => (port > 0 ? resolve(port) : reject(new Error("could not find a free port"))));
    });
  });
}
export function renderTimeoutMessage(
  what: string,
  seconds: number,
  clause = "the page may be stuck, and the renderer has been reset so the next call starts a fresh one"
): string {
  return `the render of ${what} did not answer within ${seconds}s — ${clause}`;
}
export const NODE_HOST_BUDGET_CLAUSE =
  "the Node host render did not finish in that time; render fewer bars, a lower `sampleRate`, mono `channels`, a `startBar`/`endBar` span, or raise your own client timeout — which is the other ceiling and not this server's to set";
function renderLengthFor(what: string, pattern: Pick<SequencerPattern, "totalSteps" | "bpm">, options: RenderOptions): string {
  const passes = Math.max(1, options.bars ?? 1);
  const steps = pattern.totalSteps ?? 0;
  const bpm = Math.max(20, Math.min(300, pattern.bpm ?? 120));
  if (!(steps > 0)) return `${what} (${passes} pass(es))`;
  const seconds = steps * passes * (60 / bpm / 4);
  return `${what} — ${seconds.toFixed(1)}s of audio, ${passes} pass(es) of a ${steps}-step pattern at ${bpm} bpm —`;
}
export function browserUnavailableMessage(reason: unknown): string {
  const raw = reason instanceof Error ? reason.message : String(reason);
  const detail =
    raw .split("\n")
      .filter((line) => !/pnpm/.test(line) && !/^\s*[╔║╚═]/.test(line))
      .join("\n")
      .trim() || raw.trim();
  return (
    `the default render path runs the app's own engine in Vite + Chromium, and the browser could not be started here (${detail}). ` +
    `Install Playwright's browser with \`npx playwright install --with-deps chromium\` — this repository installs with npm — or, if the \`playwright\` package itself is missing, restore it with \`npm ci\`. ` +
    `Alternatively ask for \`headless: true\`, which renders the same engine on the Node Web Audio host with no browser; the two hosts differ by a measured residual, recorded in docs/HEADLESS_CORE_PLAN.md. ` +
    `**No headless render was started instead** — a caller that did not ask for the Node host does not get it.`
  );
}
export async function withRenderTimeout<T>(work: Promise<T>, what: string, timeoutMs: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      work,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error(renderTimeoutMessage(what, Math.round(timeoutMs / 1000)))), timeoutMs);
      }),
    ]);
  } catch (error) {
    await resetRenderer();
    throw error;
  } finally {
    if (timer) clearTimeout(timer);
  }
}
export async function withNodeHostBudget<T>(work: Promise<T>, what: string, timeoutMs: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      work,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error(renderTimeoutMessage(what, Math.round(timeoutMs / 1000), NODE_HOST_BUDGET_CLAUSE))), timeoutMs);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}
export function awaitRendererStart(child: ChildProcess, timeoutMs = 60_000): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    let output = "";
    let settled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const finish = (error?: Error) => {
      if (settled) return;
      settled = true;
      if (timer) clearTimeout(timer);
      if (error) reject(error);
      else resolve();
    };
    const onData = (chunk: Buffer) => {
      output += chunk.toString();
      if (/Local:\s+http/.test(output) || /ready in/.test(output)) finish();
    };
    child.stdout?.on("data", onData);
    child.stderr?.on("data", onData);
    child.on("exit", (code) => finish(new Error(`vite exited early (${code}):\n${output}`)));
    child.on("error", (error) => finish(new Error(`could not start the dev server: ${(error as Error).message}\n${output}`)));
    timer = setTimeout(() => finish(new Error(`vite did not become ready in ${Math.round(timeoutMs / 1000)}s:\n${output}`)), timeoutMs);
  });
}
let startingPage: Promise<import("playwright").Page> | null = null;
async function ensurePage(): Promise<import("playwright").Page> {
  if (startingPage) return startingPage;
  startingPage = startRendererOnce().finally(() => { startingPage = null; });
  return startingPage;
}
async function startRendererOnce(): Promise<import("playwright").Page> {
  if (state.page) {
    const alive = !state.page.isClosed() && (state.browser?.isConnected() ?? false);
    if (alive) return state.page;
    await resetRenderer();
  } else if (state.browser && !state.browser.isConnected()) {
    await resetRenderer();
  }
  const root = appRoot();
  const port = await aFreePort();
  const viteBin = path.join(root, "node_modules", "vite", "bin", "vite.js");
  if (!existsSync(viteBin)) {
    throw new Error(`cannot render: ${viteBin} not found. Run the server from the repository root, or set GROOVE_MCP_ROOT.`);
  }
  const child = spawn(process.execPath, [viteBin, "--port", String(port), "--strictPort"], { cwd: root, env: { ...process.env, PORT: String(port) }, stdio: ["ignore", "pipe", "pipe"] });
  state.child = child;
  try {
    await awaitRendererStart(child);
    const { chromium } = await import("playwright");
    let browser: import("playwright").Browser;
    try {
      browser = await chromium.launch({ args: ["--no-sandbox"] });
    } catch (error) {
      throw new Error(browserUnavailableMessage(error));
    }
    state.browser = browser;
    const page = await browser.newPage();
    state.page = page;
    state.port = port;
    try {
      await page.goto(`http://127.0.0.1:${port}`, { waitUntil: "domcontentloaded", timeout: NAVIGATION_BUDGET_MS });
    } catch {
      await page.goto(`http://127.0.0.1:${port}`, { waitUntil: "domcontentloaded", timeout: NAVIGATION_BUDGET_MS });
    }
    return page;
  } catch (error) {
    await resetRenderer();
    throw error;
  }
}
async function resetRenderer(): Promise<void> {
  await stopRenderer();
}
export async function stopRenderer(): Promise<void> {
  const browser = state.browser;
  const child = state.child;
  state.browser = null;
  state.page = null;
  state.child = null;
  state.port = null;
  try {
    await browser?.close();
  } catch {
    /* already gone */
  }
  if (child && !child.killed) child.kill("SIGTERM");
}
export function installRendererLifecycle(): void {
  if (lifecycleInstalled) return;
  lifecycleInstalled = true;
  let shuttingDown = false;
  const shutdown = (reason: string) => {
    if (shuttingDown) return;
    shuttingDown = true;
    void (async () => {
      await stopRenderer();
      console.error(`groove-lab MCP server shutting down (${reason})`);
      process.exit(0);
    })();
  };
  process.stdin.on("end", () => shutdown("client closed stdin"));
  process.stdin.on("close", () => shutdown("client closed stdin"));
  process.on("SIGINT", () => shutdown("SIGINT"));
  process.on("SIGTERM", () => shutdown("SIGTERM"));
  process.on("exit", () => {
    try {
      if (state.child && !state.child.killed) state.child.kill("SIGKILL");
    } catch {
      /* nothing left to kill */
    }
  });
}
let lifecycleInstalled = false;
function outputDirectory(options: RenderOptions): string {
  const dir = options.outputDir || process.env.GROOVE_MCP_OUT || mkdtempSync(path.join(os.tmpdir(), "groove-mcp-"));
  mkdirSync(dir, { recursive: true });
  return dir;
}
export function sampleManifestPath(): string {
  return path.join(appRoot(), "public", "samples", "manifest.json");
}
export function sampleMirrorRoot(): string {
  return process.env.GROOVE_SAMPLE_ROOT ?? "https://r2mirror.groove.wangda.today";
}
export function hasAudioLane(pattern: SequencerPattern): boolean {
  return (pattern.tracks ?? []).some((track) => isAudioLane(track) || isSampledLane(track));
}
export interface AudioLaneCatalogueRead { text: string | null; problem: string | null; }
export function readAudioLaneCatalogue(pattern: SequencerPattern): AudioLaneCatalogueRead {
  if (!hasAudioLane(pattern)) return { text: null, problem: null };
  const manifest = sampleManifestPath();
  try {
    return { text: readFileSync(manifest, "utf8"), problem: null };
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    return { text: null, problem: `the sample manifest could not be read at ${manifest} (${reason}), so no audio lane can be resolved` };
  }
}
export interface RenderAudioPayload {
  base64: string;
  durationSec: number;
  sampleRate: number;
  channels: number;
  limiterKind: string;
  truePeakDb: number;
  integratedLufs: number;
  gs1PatchProblems?: string[];
  trackPeaksDb?: Record<string, number>;
  audioLanes?: OfflineAudioLaneReport;
  problems?: string[];
}
export async function validateArrangement(
  pattern: SequencerPattern,
  options: RenderOptions
): Promise<import("../../src/audio/WavExporter").ArrangementLaneReport> {
  const catalogueRead = readAudioLaneCatalogue(pattern);
  const { validateArrangementHeadless } = await import("./headless");
  return validateArrangementHeadless(pattern, options, catalogueRead, { publicRoot: path.join(appRoot(), "public"), sampleRoot: sampleMirrorRoot() });
}
export async function renderAudio(pattern: SequencerPattern, options: RenderOptions): Promise<RenderResult> {
  if (options.headless === true) {
    const catalogueRead = readAudioLaneCatalogue(pattern);
    const { renderPatternHeadless } = await import("./headless");
    const what = renderLengthFor(options.genreId ?? pattern.genre_id ?? "a pattern", pattern, options);
    const payload = await withNodeHostBudget(
      renderPatternHeadless(pattern, options, catalogueRead, { publicRoot: path.join(appRoot(), "public"), sampleRoot: sampleMirrorRoot() }),
      what,
      options.renderTimeoutMs ?? resolveRenderBudgetMs()
    );
    return finishRenderAudio(payload, pattern, options, catalogueRead, "node-web-audio-api");
  }
  if (process.env.GROOVE_MCP_NO_BROWSER === "1") {
    throw new Error("audio rendering is disabled (GROOVE_MCP_NO_BROWSER=1); the library, pattern, MIDI and share tools do not need a browser");
  }
  const progress = options.progress;
  const page = await runWithProgress(progress, "starting the renderer (Vite + Chromium)", ensurePage);
  const what = `${Math.max(1, Math.min(64, options.bars ?? 1))} bar(s) of ${options.genreId ?? pattern.genre_id ?? "a pattern"}`;
  const catalogueRead = readAudioLaneCatalogue(pattern);
  const sampleRoot = sampleMirrorRoot();
  let result: Awaited<ReturnType<typeof renderAudioInPage>>;
  try {
    result = await runWithProgress(progress, `rendering ${what}`, () =>
      withRenderTimeout(renderAudioInPage(page, pattern, options, catalogueRead, sampleRoot), what, options.renderTimeoutMs ?? RENDER_BUDGET_MS)
    );
  } catch (error) {
    progress?.report(RENDER_BUDGET_MS, `render failed: ${(error as Error).message}`);
    throw error;
  }
  progress?.report(RENDER_BUDGET_MS, "render finished; writing the file");
  return finishRenderAudio(result, pattern, options, catalogueRead, "browser");
}
function renderAudioInPage(
  page: import("playwright").Page,
  pattern: SequencerPattern,
  options: RenderOptions,
  catalogueRead: AudioLaneCatalogueRead,
  sampleRoot: string
): Promise<RenderAudioPayload> {
  return page.evaluate(
    async ({
      pattern: patternArg,
      format,
      bars,
      bitrateKbps,
      trackPeaks,
      sampleRate,
      channels: channelCount, masterSettings = {}, effectsOverrides,
      loudnessTrimDb,
      manifestText: manifest,
      sampleRoot: mirrorRoot,
      catalogueProblem,
    }) => {
      const specifier = (path: string) => path;
      const [wav, mp3, loudness, metrics, catalogue] = await Promise.all([
        import(/* @vite-ignore */ specifier("/src/audio/WavExporter.ts")),
        import(/* @vite-ignore */ specifier("/src/audio/Mp3Exporter.ts")),
        import(/* @vite-ignore */ specifier("/src/test/helpers/loudness.ts")),
        import(/* @vite-ignore */ specifier("/src/audio/analysisMetrics.ts")),
        import(/* @vite-ignore */ specifier("/src/data/sampleCatalogue.ts")),
      ]);
      const audioCatalogue = manifest ? catalogue.catalogueFromManifestText(manifest, mirrorRoot).assets : [];
      let audioLanes: OfflineAudioLaneReport = { lanes: [], events: 0, problems: [] };
      const barsArg = Math.max(1, Math.min(64, bars ?? 1));
      let limiterKind = "fallback";
      let gs1PatchProblems: string[] = [];
      const renderProblems: string[] = [];
      const buffer = await wav.renderPatternOffline(patternArg as never, {
        bars: barsArg,
        ...(sampleRate ? { sampleRate } : {}),
        ...(channelCount ? { channels: channelCount } : {}),
        ...(Number.isFinite(loudnessTrimDb) ? { loudnessTrimDb } : {}),
        audioLaneCatalogue: audioCatalogue,
        onAudioLanes: (report: OfflineAudioLaneReport) => {
          audioLanes = report;
        },
        ...(catalogueProblem ? { audioLaneCatalogueProblem: catalogueProblem } : {}),
        onLimiterKind: (kind: string) => {
          limiterKind = kind;
        },
        onGs1PatchProblems: (problems: readonly string[]) => {
          gs1PatchProblems = [...problems];
        },
        onProblems: (problems: readonly string[]) => {
          renderProblems.push(...problems);
        },
      });
      const channels: Float32Array[] = [];
      for (let c = 0; c < buffer.numberOfChannels; c += 1) channels.push(buffer.getChannelData(c));
      const trackPeaksDb: Record<string, number> = {};
      if (trackPeaks) {
        const tracksArg = (patternArg as unknown as { tracks: Array<Record<string, unknown>> }).tracks;
        for (let soloIdx = 0; soloIdx < tracksArg.length; soloIdx += 1) {
          const track = tracksArg[soloIdx]!;
          const solo = {
            ...(patternArg as unknown as Record<string, unknown>),
            tracks: tracksArg.map((candidate, idx) =>
              idx === soloIdx
                ? candidate
                : {
                    ...candidate,
                    steps: (candidate.steps as number[]).map(() => 0),
                    velocity: undefined,
                    ...(String(candidate.track_id).toLowerCase() === "audio" ? { sample: undefined } : {}),
                  }
            ),
          };
          try {
            const soloBuffer = await wav.renderPatternOffline(solo as never, {
              bars: barsArg,
              ...(masterSettings as Record<string, unknown>),
              ...(effectsOverrides ? { effectsOverrides } : {}), // a peak without the patch is not the mix's
              ...(audioCatalogue.length ? { audioLaneCatalogue: audioCatalogue } : {}),
            });
            const soloChannels: Float32Array[] = [];
            for (let c = 0; c < soloBuffer.numberOfChannels; c += 1) soloChannels.push(soloBuffer.getChannelData(c));
            trackPeaksDb[String(track.track_id)] = metrics.samplePeakDb(soloChannels);
          } catch {
            trackPeaksDb[String(track.track_id)] = Number.NEGATIVE_INFINITY;
          }
        }
      }
      const toBase64 = (bytes: Uint8Array): string => {
        let binary = "";
        const chunk = 0x8000;
        for (let i = 0; i < bytes.length; i += chunk) {
          binary += String.fromCharCode.apply(null, Array.from(bytes.subarray(i, i + chunk)) as unknown as number[]);
        }
        return btoa(binary);
      };
      const wavBytes = new Uint8Array(wav.encodeAudioBufferToWav(buffer));
      if (format === "mp3") {
        const encoded = await mp3.encodeAudioBufferToMp3(buffer, { bitrateKbps: bitrateKbps ?? 192 });
        const mp3Bytes = new Uint8Array(await encoded.blob.arrayBuffer());
        return {
          base64: toBase64(mp3Bytes),
          durationSec: buffer.duration,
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
      return {
        base64: toBase64(wavBytes),
        durationSec: buffer.duration,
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
    },
    {
      pattern,
      format: options.format,
      bars: options.bars,
      bitrateKbps: options.bitrateKbps,
      trackPeaks: options.trackPeaks === true,
      sampleRate: options.sampleRate,
      masterSettings: options.masterSettings,
      effectsOverrides: options.effectsOverrides,
      channels: options.channels,
      loudnessTrimDb: options.loudnessTrimDb,
      manifestText: catalogueRead.text,
      sampleRoot,
      catalogueProblem: catalogueRead.problem,
    }
  );
}
function finishRenderAudio(
  result: RenderAudioPayload,
  pattern: SequencerPattern,
  options: RenderOptions,
  catalogueRead: AudioLaneCatalogueRead,
  engine: RenderResult["engine"]
): RenderResult {
  const dir = outputDirectory(options);
  const bpm = pattern.bpm ?? 120;
  const middle = songSlug(options.nameSlug);
  const filename = `${options.genreId ?? pattern.genre_id ?? "groove"}_${middle}_${bpm}bpm.${options.format}`;
  const file = path.join(dir, filename.replace(/[^a-z0-9_.-]/gi, "_"));
  const written = Buffer.from(result.base64, "base64");
  writeFileSync(file, written);
  return {
    path: file,
    filename: path.basename(file),
    bytes: written.length,
    durationSec: result.durationSec,
    sampleRate: result.sampleRate,
    channels: result.channels,
    limiterKind: result.limiterKind,
    truePeakDb: result.truePeakDb,
    integratedLufs: result.integratedLufs,
    gs1PatchProblems: result.gs1PatchProblems ?? [],
    trackPeaksDb: result.trackPeaksDb ?? {},
    audioLanes:
      catalogueRead.problem && !result.audioLanes?.catalogueProblem
        ? { ...(result.audioLanes ?? { lanes: [], events: 0, problems: [] }), catalogueProblem: catalogueRead.problem }
        : result.audioLanes ?? { lanes: [], events: 0, problems: [] },
    problems: result.problems ?? [],
    engine,
  };
}
export function energyCurveDb(channels: Float32Array[], sampleRate: number): { curve: number[]; spreadDb: number } {
  const perWindow = Math.max(1, Math.floor(sampleRate));
  const total = channels[0]?.length ?? 0;
  const windows: number[] = [];
  for (let start = 0; start + perWindow <= total; start += perWindow) {
    let sum = 0;
    let count = 0;
    for (const channel of channels) {
      for (let i = start; i < start + perWindow; i += 1) {
        const value = channel[i];
        sum += value * value;
        count += 1;
      }
    }
    const rms = Math.sqrt(sum / Math.max(1, count));
    windows.push(Number((20 * Math.log10(Math.max(rms, 1e-6))).toFixed(2)));
  }
  const spread = windows.length ? Math.max(...windows) - Math.min(...windows) : 0;
  return { curve: windows, spreadDb: Number(spread.toFixed(2)) };
}
import { analyseWavFile } from "./analysis";
export { analyseWavFile };
export function decodeWav(buffer: Buffer): { channels: Float32Array[]; sampleRate: number } {
  if (buffer.length < 44 || buffer.toString("ascii", 0, 4) !== "RIFF" || buffer.toString("ascii", 8, 12) !== "WAVE") {
    throw new Error("not a RIFF/WAVE file");
  }
  let offset = 12;
  let format = 0;
  let channelCount = 0;
  let sampleRate = 0;
  let bits = 0;
  let dataStart = 0;
  let dataLength = 0;
  while (offset + 8 <= buffer.length) {
    const id = buffer.toString("ascii", offset, offset + 4);
    const size = buffer.readUInt32LE(offset + 4);
    const body = offset + 8;
    if (id === "fmt ") {
      format = buffer.readUInt16LE(body);
      channelCount = buffer.readUInt16LE(body + 2);
      sampleRate = buffer.readUInt32LE(body + 4);
      bits = buffer.readUInt16LE(body + 14);
    } else if (id === "data") {
      dataStart = body;
      dataLength = size;
      break;
    }
    offset = body + size + (size % 2);
  }
  if (format !== 1 || bits !== 16) throw new Error("only 16-bit PCM WAV is supported (what the exporter writes)");
  const frames = Math.floor(dataLength / (channelCount * 2));
  const channels: Float32Array[] = Array.from({ length: channelCount }, () => new Float32Array(frames));
  for (let frame = 0; frame < frames; frame += 1) {
    for (let channel = 0; channel < channelCount; channel += 1) {
      channels[channel][frame] = buffer.readInt16LE(dataStart + (frame * channelCount + channel) * 2) / 32768;
    }
  }
  return { channels, sampleRate };
}
export function measure(channels: Float32Array[], sampleRate: number, only?: { discontinuities?: boolean }): Record<string, unknown> {
  const clicks = only?.discontinuities === false ? null : clickAnalysis(channels, sampleRate);
  const fingerprint = fingerprintChannels(channels, sampleRate);
  return {
    truePeakDb: truePeakDbChannels(channels),
    samplePeakDb: samplePeakDb(channels),
    integratedLufs: measureLoudness(channels, sampleRate).integratedLufs,
    pinnedSamples: clippedSampleCount(channels),
    discontinuities: clicks === null ? undefined : clicks.count,
    worstDiscontinuityDb: clicks === null ? undefined : clicks.worstDb,
    worstDiscontinuitySec: clicks === null || clicks.worstIndex === null ? undefined : Number((clicks.worstIndex / sampleRate).toFixed(4)),
    correlation: channels.length > 1 ? channelCorrelation(channels[0], channels[1]) : 1,
    sideToMidDb: sideToMidDb(channels),
    tailRmsDb: tailRmsDb(channels, sampleRate, 50),
    finalPeakDb: finalPeakDb(channels, sampleRate, 5),
    centroidHz: fingerprint.centroidHz,
    bandDb: fingerprint.bandDb,
  };
}
export function mergeRenderProblems(existing: readonly string[], incoming: readonly string[]): string[] {
  const merged = [...existing];
  for (const problem of incoming) if (!merged.includes(problem)) merged.push(problem);
  return merged;
}
export interface StemResult {
  path: string;
  filename: string;
  trackName: string;
  trackIdx: number;
  bytes: number;
  durationSec: number;
  sampleRate: number;
  channels: number;
  truePeakDb: number;
  silent: boolean;
}
function renderStemInPage(
  page: import("playwright").Page,
  pattern: SequencerPattern,
  options: RenderOptions,
  index: number,
  catalogueRead: AudioLaneCatalogueRead,
  sampleRoot: string
) {
  return withRenderTimeout(
    page.evaluate(
      async ({ pattern: patternArg, stemTrackIdx, bars, sampleRate: rate, channels: channelCount, masterSettings = {}, effectsOverrides, manifestText: manifest, sampleRoot: mirrorRoot, catalogueProblem }) => {
        const specifier = (path: string) => path;
        const [wav, loudness, catalogue] = await Promise.all([
          import(/* @vite-ignore */ specifier("/src/audio/WavExporter.ts")),
          import(/* @vite-ignore */ specifier("/src/test/helpers/loudness.ts")),
          import(/* @vite-ignore */ specifier("/src/data/sampleCatalogue.ts")),
        ]);
        const audioCatalogue = manifest ? catalogue.catalogueFromManifestText(manifest, mirrorRoot).assets : [];
        let audioLanes: OfflineAudioLaneReport = { lanes: [], events: 0, problems: [] };
        const renderProblems: string[] = [];
        const buffer = await wav.renderPatternOffline(patternArg as never, {
          bars: Math.max(1, Math.min(64, bars ?? 1)),
          stemTrackIdx,
          ...(rate ? { sampleRate: rate } : {}),
          ...(channelCount ? { channels: channelCount } : {}),
          audioLaneCatalogue: audioCatalogue,
          onAudioLanes: (report: OfflineAudioLaneReport) => {
            audioLanes = report;
          },
          onProblems: (list: readonly string[]) => {
            renderProblems.push(...list);
          },
          ...(catalogueProblem ? { audioLaneCatalogueProblem: catalogueProblem } : {}),
        });
        const channelsOut: Float32Array[] = [];
        for (let c = 0; c < buffer.numberOfChannels; c += 1) channelsOut.push(buffer.getChannelData(c));
        const bytes = wav.encodeAudioBufferToWav(buffer);
        let binary = "";
        const view = new Uint8Array(bytes);
        const chunk = 0x8000;
        for (let i = 0; i < view.length; i += chunk) {
          binary += String.fromCharCode(...view.subarray(i, i + chunk));
        }
        return {
          base64: btoa(binary),
          durationSec: buffer.duration,
          sampleRate: buffer.sampleRate,
          channels: buffer.numberOfChannels,
          truePeakDb: loudness.truePeakDbChannels(channelsOut),
          audioLanes,
          problems: renderProblems,
        };
      },
      {
        pattern,
        stemTrackIdx: index,
        bars: options.bars,
        sampleRate: options.sampleRate,
        masterSettings: options.masterSettings,
        effectsOverrides: options.effectsOverrides,
        channels: options.channels,
        manifestText: catalogueRead.text,
        sampleRoot,
        catalogueProblem: catalogueRead.problem,
      }
    ),
    `stem ${index + 1} of ${pattern.tracks.length}`,
    options.renderTimeoutMs ?? RENDER_BUDGET_MS
  );
}
export async function renderStems(
  pattern: SequencerPattern,
  options: RenderOptions
): Promise<{ dir: string; stems: StemResult[]; sampleRate: number; bpm: number; audioLanes: OfflineAudioLaneReport; problems: string[]; engine: "browser" | "node-web-audio-api" }> {
  const headless = options.headless === true;
  if (!headless && process.env.GROOVE_MCP_NO_BROWSER === "1") {
    throw new Error(
      "audio rendering is disabled (GROOVE_MCP_NO_BROWSER=1); stems are rendered through the same offline engine as everything else, or ask for `headless: true` to render on the Node Web Audio host"
    );
  }
  const page = headless ? null : await runWithProgress(options.progress, "starting the renderer (Vite + Chromium)", ensurePage);
  const dir = outputDirectory(options);
  const bpm = pattern.bpm || 120;
  const stems: StemResult[] = [];
  let sampleRate = options.sampleRate ?? 44100;
  const laneLanes: OfflineAudioLaneReport["lanes"] = [];
  const laneProblems: OfflineAudioLaneReport["problems"] = [];
  let laneEvents = 0;
  let laneCatalogueProblem: string | undefined;
  let renderProblems: string[] = [];
  const catalogueRead = readAudioLaneCatalogue(pattern);
  const sampleRoot = sampleMirrorRoot();
  const renderPatternHeadless = headless ? (await import("./headless")).renderPatternHeadless : null;
  const headlessContext = { publicRoot: path.join(appRoot(), "public"), sampleRoot };
  const totalTracks = Math.max(1, pattern.tracks.length);
  let framesRendered = 0;
  const stemProgress = (index: number, framesBefore: number): ProgressReporter | undefined => {
    const outer = options.progress;
    if (!outer) return undefined;
    return {
      report: (progressMs, message) => outer.report(progressMs, message),
      reportOf: (frames, total, message) =>
        outer.reportOf(
          framesBefore + frames,
          total === undefined ? undefined : framesBefore + total,
          `track ${index + 1}/${totalTracks}: ${message}`
        ),
    };
  };
  for (let index = 0; index < pattern.tracks.length; index += 1) {
    const track = pattern.tracks[index]!;
    const trackName = track.name || track.track_id || `track_${index + 1}`;
    if (headless) {
      options.progress?.reportOf(framesRendered, undefined, `rendering stem ${index + 1} of ${totalTracks}: ${trackName}`);
    } else {
      options.progress?.report(((index + 1) / totalTracks) * RENDER_BUDGET_MS, `rendering stem ${index + 1} of ${totalTracks}: ${trackName}`);
    }
    const rendered = headless
      ? await withNodeHostBudget(
          renderPatternHeadless!(
            pattern,
            { ...options, bars: options.bars ?? 1, stemTrackIdx: index, chunks: 1, progress: stemProgress(index, framesRendered) },
            catalogueRead,
            headlessContext
          ),
          `stem ${index + 1} of ${pattern.tracks.length} (${trackName})`,
          options.renderTimeoutMs ?? resolveRenderBudgetMs()
        )
      : await renderStemInPage(page!, pattern, options, index, catalogueRead, sampleRoot);
    framesRendered += Math.round(rendered.durationSec * rendered.sampleRate);
    const bytes = Buffer.from(rendered.base64, "base64");
    const filename = stemFilename(track.name || track.track_id || `track_${index + 1}`, index, bpm);
    const target = path.join(dir, filename);
    writeFileSync(target, bytes);
    sampleRate = rendered.sampleRate;
    laneLanes.push(...(rendered.audioLanes?.lanes ?? []));
    laneProblems.push(...(rendered.audioLanes?.problems ?? []));
    laneEvents += rendered.audioLanes?.events ?? 0;
    laneCatalogueProblem = laneCatalogueProblem ?? rendered.audioLanes?.catalogueProblem;
    renderProblems = mergeRenderProblems(renderProblems, rendered.problems ?? []);
    stems.push({
      path: target,
      filename,
      trackName: track.name || track.track_id || `track_${index + 1}`,
      trackIdx: index,
      bytes: bytes.length,
      durationSec: Number(rendered.durationSec.toFixed(3)),
      sampleRate: rendered.sampleRate,
      channels: rendered.channels,
      truePeakDb: Number(rendered.truePeakDb.toFixed(2)),
      silent: rendered.truePeakDb <= -120,
    });
  }
  const catalogueProblem = laneCatalogueProblem ?? catalogueRead.problem;
  if (!headless) options.progress?.report(RENDER_BUDGET_MS, `all ${stems.length} stem(s) rendered`);
  return {
    dir,
    stems,
    sampleRate,
    bpm,
    problems: renderProblems,
    audioLanes: { lanes: laneLanes, events: laneEvents, problems: laneProblems, ...(catalogueProblem ? { catalogueProblem } : {}) },
    engine: headless ? "node-web-audio-api" : "browser",
  };
}
export interface InstrumentNoteResolution { assetId: string; midi: number; engine: "browser" | "node-web-audio-api"; resolved: AuditionResult["resolved"]; }
export interface AuditionResult {
  path: string;
  filename: string;
  assetId: string;
  midi: number;
  bytes: number;
  durationSec: number;
  sampleRate: number;
  channels: number;
  truePeakDb: number;
  silent: boolean;
  engine: "browser" | "node-web-audio-api";
  resolved: {
    samplePath: string;
    ratio: number;
    rootKey?: number;
    group?: number;
    offBy?: number;
    oneShot?: boolean;
    notePolyphony?: number;
    switchState?: number;
    switchLabel?: string;
  };
}
export function auditionFilename(assetId: string, midi: number): string {
  return `${songSlug(assetId) || "instrument"}_note${midi}.wav`;
}
export async function auditionInstrumentNote(
  assetId: string,
  midi: number,
  options: RenderOptions & { seconds?: number; gainDb?: number; resolveOnly?: boolean } = { format: "wav" }
): Promise<AuditionResult | InstrumentNoteResolution> {
  const headless = options.headless === true;
  if (!headless && process.env.GROOVE_MCP_NO_BROWSER === "1") {
    throw new Error(
      "audio rendering is disabled (GROOVE_MCP_NO_BROWSER=1); auditioning renders through the same offline engine as the other audio tools, or ask for `headless: true` to render on the Node Web Audio host"
    );
  }
  const dir = outputDirectory(options);
  const manifestText = readFileSync(sampleManifestPath(), "utf8");
  const root = sampleMirrorRoot();
  const seconds = Math.min(10, Math.max(0.1, options.seconds ?? 2));
  if (headless) {
    const { renderInstrumentNoteHeadless } = await import("./headless");
    const payload = await renderInstrumentNoteHeadless(assetId, midi, { ...options, seconds }, { publicRoot: path.join(appRoot(), "public"), sampleRoot: root, manifestText });
    if ("error" in payload) throw new Error(payload.error);
    if ("resolvedOnly" in payload) return { assetId, midi, resolved: payload.resolved, engine: "node-web-audio-api" };
    const bytes = Buffer.from(payload.base64, "base64");
    const filename = auditionFilename(assetId, midi);
    const target = path.join(dir, filename);
    writeFileSync(target, bytes);
    return {
      path: target,
      filename,
      assetId,
      midi,
      bytes: bytes.length,
      durationSec: Number(payload.durationSec.toFixed(3)),
      sampleRate: payload.sampleRate,
      channels: payload.channels,
      truePeakDb: Number(payload.truePeakDb.toFixed(2)),
      silent: payload.truePeakDb <= -120,
      engine: "node-web-audio-api",
      resolved: payload.resolved,
    };
  }
  const page = await ensurePage();
  const rendered = await page.evaluate(
    async ({ manifestText: text, root: sampleRoot, assetId: id, midi: note, seconds: length, sampleRate: rate, gainDb, resolveOnly }) => {
      const specifier = (path: string) => path;
      const [catalogue, loaderModule, graph, loudness, exporter] = await Promise.all([
        import(/* @vite-ignore */ specifier("/src/data/sampleCatalogue.ts")),
        import(/* @vite-ignore */ specifier("/src/audio/sampleLoader.ts")),
        import(/* @vite-ignore */ specifier("/src/audio/browserSampleGraph.ts")),
        import(/* @vite-ignore */ specifier("/src/test/helpers/loudness.ts")),
        import(/* @vite-ignore */ specifier("/src/audio/WavExporter.ts")),
      ]);
      const { assets } = catalogue.catalogueFromManifestText(text, sampleRoot);
      const sampleRateValue = rate ?? 44100;
      const frames = Math.ceil(sampleRateValue * length);
      const context = new OfflineAudioContext(1, frames, sampleRateValue);
      const loader = loaderModule.createSampleLoader(graph.browserSampleDecoder(context), assets);
      let loaded;
      try {
        loaded = await loader.loadNote(id, note);
      } catch (error) {
        return { error: error instanceof Error ? error.message : String(error) };
      }
      const resolved = {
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
      if (resolveOnly) return { resolved, resolvedOnly: true };
      const source = context.createBufferSource();
      source.buffer = loaded.buffer;
      source.playbackRate.value = loaded.ratio;
      const gain = context.createGain();
      gain.gain.value = Math.pow(10, (gainDb ?? 0) / 20);
      source.connect(gain).connect(context.destination);
      source.start(0);
      const buffer = await context.startRendering();
      const channel = buffer.getChannelData(0);
      const bytes = exporter.encodeAudioBufferToWav(buffer);
      let binary = "";
      const view = new Uint8Array(bytes);
      const chunkSize = 0x8000;
      for (let i = 0; i < view.length; i += chunkSize) binary += String.fromCharCode(...view.subarray(i, i + chunkSize));
      return {
        base64: btoa(binary),
        durationSec: buffer.duration,
        sampleRate: buffer.sampleRate,
        channels: buffer.numberOfChannels,
        truePeakDb: loudness.truePeakDbChannels([channel]),
        resolved,
      };
    },
    { manifestText, root, assetId, midi, seconds, sampleRate: options.sampleRate, gainDb: options.gainDb, resolveOnly: options.resolveOnly === true }
  );
  if ("error" in rendered) throw new Error(rendered.error);
  if ("resolvedOnly" in rendered) {
    return { assetId, midi, resolved: rendered.resolved, engine: "browser" };
  }
  const bytes = Buffer.from(rendered.base64, "base64");
  const filename = auditionFilename(assetId, midi);
  const target = path.join(dir, filename);
  writeFileSync(target, bytes);
  return {
    path: target,
    filename,
    assetId,
    midi,
    bytes: bytes.length,
    durationSec: Number(rendered.durationSec.toFixed(3)),
    sampleRate: rendered.sampleRate,
    channels: rendered.channels,
    truePeakDb: Number(rendered.truePeakDb.toFixed(2)),
    silent: rendered.truePeakDb <= -120,
    engine: "browser",
    resolved: rendered.resolved,
  };
}
