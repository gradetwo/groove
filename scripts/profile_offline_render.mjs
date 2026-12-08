#!/usr/bin/env node
import { spawn } from "node:child_process";
import { writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const ROOT = process.cwd();
const argv = process.argv.slice(2);
const argValue = (flag, fallback) => {
  const inline = argv.find((a) => a.startsWith(`${flag}=`));
  return inline ? inline.slice(flag.length + 1) : fallback;
};
const GENRE = argValue("--genre", "chicago-house");
const BARS = Number(argValue("--bars", "8"));
const RUNS = Math.max(1, Number(argValue("--runs", "3")));
const MODE = argValue("--mode", "render");
const PORT = Number(argValue("--port", "3191"));
const OUT = argValue("--out", "");
const VERBOSE = argv.includes("--verbose");
const BROWSER = argValue("--browser", "shell");
const ARM_LIST = argValue("--arms", "baseline,reverb-convolution,comp-off,silent,drums-only,only-chords,no-graph").split(",");
const LAUNCH_OPTIONS = BROWSER === "chromium" ? { channel: "chromium", args: ["--no-sandbox"] } : { args: ["--no-sandbox"] };
const BASE_URL = `http://127.0.0.1:${PORT}`;
const { chromium } = require("playwright");
const viteBin = path.join(ROOT, "node_modules", "vite", "bin", "vite.js");
const server = spawn(process.execPath, [viteBin, "--port", String(PORT), "--strictPort"], { cwd: ROOT, stdio: ["ignore", "pipe", "pipe"] });
server.stderr.on("data", (chunk) => process.stderr.write(`  [vite] ${chunk}`));
async function waitForServer() {
  for (let i = 0; i < 120; i++) {
    try {
      const res = await fetch(BASE_URL, { signal: AbortSignal.timeout(1000) });
      if (res.ok || res.status === 404) return;
    } catch {
      /* not up yet */
    }
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error("vite did not start");
}
const sum = (values) => values.reduce((a, b) => a + b, 0);
const median = (values) => {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
};
const round = (value, digits = 1) => Number(value.toFixed(digits));
const secs = (value) => `${round(value / 1000, 3)} s`;
const IN_PAGE_FIXTURE = async ({ genreId, bars }) => {
  const { GENRES_MAP } = await import("/src/data/genres/index.ts");
  const { patternFromGenre } = await import("/src/data/genreMix.ts");
  const genre = GENRES_MAP[genreId];
  if (!genre) return { error: `no genre ${genreId}` };
  const pattern = patternFromGenre(genre);
  const tracks = pattern.tracks.map((track) => ({
    id: track.track_id,
    instrument: track.instrument,
    steps: track.steps.length,
    onsets: track.steps.filter((s) => s > 0).length,
    hasSample: Boolean(track.sample),
  }));
  return {
    genreId,
    genreName: genre.name,
    defaultBpm: genre.default_bpm,
    bars,
    totalSteps: pattern.tracks[0]?.steps.length ?? 0,
    tracks,
    pattern: { genre_id: pattern.genre_id, bpm: pattern.bpm, totalSteps: pattern.totalSteps },
  };
};
const IN_PAGE_RENDER = async ({ genreId, bars, runs, mode }) => {
  const controlMs = async () => {
    const ctx = new OfflineAudioContext(2, 22050, 44100);
    const gain = ctx.createGain();
    gain.gain.value = 0.2;
    gain.connect(ctx.destination);
    for (let i = 0; i < 4; i += 1) {
      const osc = ctx.createOscillator();
      osc.type = "sawtooth";
      osc.frequency.value = 110 * (i + 1);
      osc.connect(gain);
      osc.start(0);
      osc.stop(0.5);
    }
    const t0 = performance.now();
    await ctx.startRendering();
    return performance.now() - t0;
  };
  const { GENRES_MAP } = await import("/src/data/genres/index.ts");
  const { patternFromGenre } = await import("/src/data/genreMix.ts");
  const wav = await import("/src/audio/WavExporter.ts");
  const genre = GENRES_MAP[genreId];
  const pattern = patternFromGenre(genre);
  const device = { userAgent: navigator.userAgent, hardwareConcurrency: navigator.hardwareConcurrency, deviceMemory: navigator.deviceMemory ?? null };
  const results = [];
  for (let run = 0; run < runs; run += 1) {
    const sink = { phases: {}, onPhase: (name, ms, totalMs) => console.log(`    [phase] ${name} ${ms.toFixed(1)} ms @ ${totalMs.toFixed(1)} ms`) };
    globalThis.__grooveRenderTimings = sink;
    const controlBefore = await controlMs();
    const startedAt = performance.now();
    const buffer = await wav.renderPatternOffline(pattern, { bars });
    const renderFinishedAt = performance.now();
    const encodeStartedAt = performance.now();
    const byteLength = wav.encodeAudioBufferToWav(buffer).byteLength;
    const encodeFinishedAt = performance.now();
    const controlAfter = await controlMs();
    globalThis.__grooveRenderTimings = null;
    const realtimeSec = buffer.length / buffer.sampleRate;
    results.push({
      run,
      device,
      controlMs: (controlBefore + controlAfter) / 2,
      sampleRate: buffer.sampleRate,
      channels: buffer.numberOfChannels,
      frames: buffer.length,
      audioSec: realtimeSec,
      renderMs: renderFinishedAt - startedAt,
      encodeMs: encodeFinishedAt - encodeStartedAt,
      bytes: byteLength,
      phases: { ...sink.phases },
      meta: { ...(sink.meta ?? {}) },
    });
  }
  return { device, pattern: { genreId, bars, bpm: pattern.bpm }, results };
};
const IN_PAGE_ABLATE = async ({ genreId, bars, arm }) => {
  const controlMs = async () => {
    const ctx = new OfflineAudioContext(2, 22050, 44100);
    const gain = ctx.createGain();
    gain.gain.value = 0.2;
    gain.connect(ctx.destination);
    for (let i = 0; i < 4; i += 1) {
      const osc = ctx.createOscillator();
      osc.type = "sawtooth";
      osc.frequency.value = 110 * (i + 1);
      osc.connect(gain);
      osc.start(0);
      osc.stop(0.5);
    }
    const t0 = performance.now();
    await ctx.startRendering();
    return performance.now() - t0;
  };
  const { GENRES_MAP } = await import("/src/data/genres/index.ts");
  const { patternFromGenre } = await import("/src/data/genreMix.ts");
  const wav = await import("/src/audio/WavExporter.ts");
  const genre = GENRES_MAP[genreId];
  const base = patternFromGenre(genre);
  const silent = arm.startsWith("silent");
  const stage = silent ? arm.slice("silent".length).replace(/^-/, "") : "";
  const pattern = silent ? { ...base, tracks: base.tracks.map((t) => ({ ...t, steps: t.steps.map(() => 0) })) } : base;
  const sink = { phases: {} };
  globalThis.__grooveRenderTimings = sink;
  globalThis.__grooveRenderAblation = null;
  const controlBefore = await controlMs();
  const startedAt = performance.now();
  let buffer;
  if (silent) {
    if (stage === "reverb" || stage === "reverb-comp") globalThis.__grooveRenderAblation = "reverb-convolution";
    buffer = await wav.renderPatternOffline(pattern, {
      bars,
      ...(stage === "comp" || stage === "reverb-comp" ? { masterBusCompEnabled: false } : {}),
      ...(stage === "fx" ? { bypassFxRack: true } : {}),
      ...(stage === "graph" ? { directOut: true } : {}),
    });
  } else if (arm === "reverb-convolution") {
    globalThis.__grooveRenderAblation = "reverb-convolution";
    buffer = await wav.renderPatternOffline(base, { bars });
  } else if (arm === "silent") {
    buffer = await wav.renderPatternOffline(
      { ...base, tracks: base.tracks.map((t) => ({ ...t, steps: t.steps.map(() => 0) })) },
      { bars }
    );
  } else if (arm.startsWith("only-")) {
    const lane = arm.slice("only-".length);
    buffer = await wav.renderPatternOffline(
      { ...base, tracks: base.tracks.map((t) => (String(t.track_id) === lane ? t : { ...t, steps: t.steps.map(() => 0) })) },
      { bars }
    );
  } else if (arm === "no-graph") {
    buffer = await wav.renderPatternOffline(base, { bars, directOut: true });
  } else if (arm === "drums-only") {
    buffer = await wav.renderPatternOffline(
      { ...base, tracks: base.tracks.map((t, i) => (i === 0 ? t : { ...t, steps: t.steps.map(() => 0) })) },
      { bars }
    );
  } else if (arm === "comp-off") {
    buffer = await wav.renderPatternOffline(base, { bars, masterBusCompEnabled: false });
  } else {
    buffer = await wav.renderPatternOffline(base, { bars });
  }
  const renderFinishedAt = performance.now();
  const controlAfter = await controlMs();
  globalThis.__grooveRenderTimings = null;
  globalThis.__grooveRenderAblation = null;
  return {
    arm,
    audioSec: buffer.length / buffer.sampleRate,
    renderMs: renderFinishedAt - startedAt,
    controlMs: (controlBefore + controlAfter) / 2,
    phases: { ...sink.phases },
    meta: { ...(sink.meta ?? {}) },
  };
};
const IN_PAGE_MCP = async ({ genreId, bars }) => {
  const { GENRES_MAP } = await import("/src/data/genres/index.ts");
  const { patternFromGenre } = await import("/src/data/genreMix.ts");
  const wav = await import("/src/audio/WavExporter.ts");
  const pattern = patternFromGenre(GENRES_MAP[genreId]);
  const sink = { phases: {} };
  globalThis.__grooveRenderTimings = sink;
  const buffer = await wav.renderPatternOffline(pattern, { bars });
  const bytes = new Uint8Array(wav.encodeAudioBufferToWav(buffer));
  globalThis.__grooveRenderTimings = null;
  const base64StartedAt = performance.now();
  let binary = "";
  for (let i = 0; i < bytes.length; i += 8192) binary += String.fromCharCode.apply(null, bytes.subarray(i, i + 8192));
  const base64 = btoa(binary);
  return {
    base64,
    base64Ms: performance.now() - base64StartedAt,
    bytes: bytes.byteLength,
    audioSec: buffer.length / buffer.sampleRate,
    phases: { ...sink.phases },
    meta: { ...(sink.meta ?? {}) },
  };
};
const IN_PAGE_RATE_SWEEP = async ({ genreId, bars, sampleRate, channels, silent }) => {
  const controlMs = async () => {
    const ctx = new OfflineAudioContext(2, 22050, 44100);
    const gain = ctx.createGain();
    gain.gain.value = 0.2;
    gain.connect(ctx.destination);
    for (let i = 0; i < 4; i += 1) {
      const osc = ctx.createOscillator();
      osc.type = "sawtooth";
      osc.frequency.value = 110 * (i + 1);
      osc.connect(gain);
      osc.start(0);
      osc.stop(0.5);
    }
    const t0 = performance.now();
    await ctx.startRendering();
    return performance.now() - t0;
  };
  const { GENRES_MAP } = await import("/src/data/genres/index.ts");
  const { patternFromGenre } = await import("/src/data/genreMix.ts");
  const wav = await import("/src/audio/WavExporter.ts");
  const base = patternFromGenre(GENRES_MAP[genreId]);
  const pattern = silent ? { ...base, tracks: base.tracks.map((t) => ({ ...t, steps: t.steps.map(() => 0) })) } : base;
  const sink = { phases: {} };
  globalThis.__grooveRenderTimings = sink;
  const controlBefore = await controlMs();
  const startedAt = performance.now();
  const buffer = await wav.renderPatternOffline(pattern, { bars, sampleRate, channels });
  const finishedAt = performance.now();
  const controlAfter = await controlMs();
  globalThis.__grooveRenderTimings = null;
  return {
    sampleRate,
    channels,
    silent,
    controlMs: (controlBefore + controlAfter) / 2,
    audioSec: buffer.length / buffer.sampleRate,
    frames: buffer.length,
    renderMs: finishedAt - startedAt,
    startRenderingWall: sink.phases["meta:startRenderingWall"] ?? 0,
    phases: { ...sink.phases },
  };
};
const IN_PAGE_CONTROL = async ({ seconds, sampleRate, channels, oscillators }) => {
  const frames = Math.round(seconds * sampleRate);
  const ctx = new OfflineAudioContext(channels, frames, sampleRate);
  const gain = ctx.createGain();
  gain.gain.value = 0.2;
  gain.connect(ctx.destination);
  for (let i = 0; i < oscillators; i += 1) {
    const osc = ctx.createOscillator();
    osc.type = "sawtooth";
    osc.frequency.value = 110 * (i + 1);
    osc.connect(gain);
    osc.start(0);
    osc.stop(seconds);
  }
  const startedAt = performance.now();
  const rendered = await ctx.startRendering();
  const finishedAt = performance.now();
  return { seconds, sampleRate, channels, oscillators, frames: rendered.length, ms: finishedAt - startedAt };
};
const IN_PAGE_ANALYSIS = async ({ genreId, bars }) => {
  const { GENRES_MAP } = await import("/src/data/genres/index.ts");
  const { patternFromGenre } = await import("/src/data/genreMix.ts");
  const wav = await import("/src/audio/WavExporter.ts");
  const pattern = patternFromGenre(GENRES_MAP[genreId]);
  const sink = { phases: {} };
  globalThis.__grooveRenderTimings = sink;
  const startedAt = performance.now();
  const buffer = await wav.renderPatternOffline(pattern, { bars, sampleRate: 8000, channels: 1 });
  const finishedAt = performance.now();
  globalThis.__grooveRenderTimings = null;
  return {
    audioSec: buffer.length / buffer.sampleRate,
    renderMs: finishedAt - startedAt,
    sampleRate: buffer.sampleRate,
    channels: buffer.numberOfChannels,
    phases: { ...sink.phases },
    meta: { ...(sink.meta ?? {}) },
  };
};
function printPhaseTable(label, channels) {
  const names = new Set();
  for (const channel of channels) for (const key of Object.keys(channel.phases)) names.add(key);
  const rows = [...names].map((name) => ({
    name,
    ms: median(channels.map((c) => c.phases[name] ?? 0)),
  }));
  rows.sort((a, b) => b.ms - a.ms);
  console.log(`\n${label} — median over ${channels.length} run(s)`);
  console.log(`  ${"phase".padEnd(34)} ${"ms".padStart(9)}   share of total`);
  for (const row of rows) {
    const total = median(channels.map((c) => c.phases["meta:totalWall"] ?? c.renderMs));
    const share = total > 0 ? `  ${((row.ms / total) * 100).toFixed(1)}%` : "";
    console.log(`  ${row.name.padEnd(34)} ${row.ms.toFixed(1).padStart(9)}${share}`);
  }
}
async function main() {
  await waitForServer();
  console.log(`offline render profile — fixture: ${GENRE} (${BARS} bars), mode ${MODE}, ${RUNS} run(s)`);
  console.log(`load average at start: ${(await import("node:fs")).readFileSync("/proc/loadavg", "utf8").trim()}`);
  console.log(`browser: ${BROWSER === "chromium" ? "full headless Chromium (AudioWorklet present)" : "chrome-headless-shell (no AudioWorklet)"}`);
  const browser = await chromium.launch(LAUNCH_OPTIONS);
  const page = await browser.newPage();
  page.on("console", (msg) => {
    if (msg.type() === "error") console.error(`  [page error] ${msg.text()}`);
    else if (VERBOSE) console.log(`  [page] ${msg.text()}`);
  });
  await page.route("**/__render_profile__.html", (route) =>
    route.fulfill({ contentType: "text/html", body: '<!doctype html><html><head><meta charset="utf-8"><title>render profile</title></head><body></body></html>' })
  );
  await page.goto(`${BASE_URL}/__render_profile__.html`, { waitUntil: "domcontentloaded", timeout: 60000 });
  if (MODE === "control") {
    console.log("\ncontrol — four oscillators, one gain, into the destination (no app code):");
    console.log("  seconds   rate  ch  osc   frames    wall ms   ×realtime");
    for (const config of [
      { seconds: 0.5, sampleRate: 44100, channels: 2 },
      { seconds: 2, sampleRate: 44100, channels: 2 },
      { seconds: 10, sampleRate: 44100, channels: 2 },
      { seconds: 17, sampleRate: 44100, channels: 2 },
      { seconds: 10, sampleRate: 8000, channels: 2 },
      { seconds: 10, sampleRate: 44100, channels: 1 },
      { seconds: 10, sampleRate: 44100, channels: 2, oscillators: 64 },
    ]) {
      const result = await page.evaluate(IN_PAGE_CONTROL, { oscillators: 4, ...config });
      console.log(
        `  ${String(result.seconds).padStart(7)}  ${String(result.sampleRate).padStart(5)}  ${result.channels}  ${String(result.oscillators).padStart(3)}  ` +
          `${String(result.frames).padStart(8)}  ${result.ms.toFixed(1).padStart(9)}  ${(result.seconds / (result.ms / 1000)).toFixed(2).padStart(8)}×`
      );
    }
    await browser.close().catch(() => {});
    server.kill("SIGTERM");
    return;
  }
  const fixture = await page.evaluate(IN_PAGE_FIXTURE, { genreId: GENRE, bars: BARS });
  if (fixture.error) throw new Error(fixture.error);
  console.log(
    `\nfixture: ${fixture.genreName} (${fixture.genreId}), default ${fixture.defaultBpm} BPM, ${fixture.bars} bars, ` +
      `${fixture.tracks.length} lanes, ${fixture.totalSteps} steps/lane`
  );
  for (const track of fixture.tracks) {
    console.log(
      `  ${String(track.id).padEnd(12)} ${String(track.instrument ?? "-").padEnd(20)} ${String(track.onsets).padStart(3)} onsets over ${track.steps} steps` +
        (track.hasSample ? "  [audio lane]" : "")
    );
  }
  if (MODE === "ablate") {
    const arms = ARM_LIST;
    const byArm = {};
    const counts = new Map();
    for (const arm of arms) counts.set(arm, (counts.get(arm) ?? 0) + 1);
    const seen = new Map();
    for (const arm of arms) {
      const n = (seen.get(arm) ?? 0) + 1;
      seen.set(arm, n);
      byArm[counts.get(arm) > 1 ? `${arm}#${n}` : arm] = [];
    }
    for (let round = 0; round < RUNS; round += 1) {
      const seenInRound = new Map();
      for (const arm of arms) {
        const n = (seenInRound.get(arm) ?? 0) + 1;
        seenInRound.set(arm, n);
        const key = counts.get(arm) > 1 ? `${arm}#${n}` : arm;
        byArm[key].push(await page.evaluate(IN_PAGE_ABLATE, { genreId: GENRE, bars: BARS, arm }));
      }
    }
    const keys = Object.keys(byArm);
    const referenceControl = median(keys.flatMap((key) => byArm[key].map((s) => s.controlMs)));
    const summarise = (samples) => {
      const norma = (pick) => samples.map((s) => pick(s) * (referenceControl / s.controlMs));
      return {
        renderMs: median(samples.map((s) => s.renderMs)),
        renderMsNorm: median(norma((s) => s.renderMs)),
        startRenderingWall: median(samples.map((s) => s.phases["meta:startRenderingWall"] ?? 0)),
        startRenderingWallNorm: median(norma((s) => s.phases["meta:startRenderingWall"] ?? 0)),
        controlMs: median(samples.map((s) => s.controlMs)),
        audioSec: samples[0].audioSec,
        n: samples.length,
      };
    };
    console.log(`\nreference control render (0.5 s trivial graph): ${referenceControl.toFixed(1)} ms`);
    console.log(`\n${"arm".padEnd(16)} ${"raw render".padStart(11)} ${"load-normalised".padStart(16)} ${"×realtime".padStart(10)} ${"control ms".padStart(11)}  n`);
    for (const arm of keys) {
      const row = summarise(byArm[arm]);
      console.log(
        `  ${arm.padEnd(14)} ${(row.renderMs / 1000).toFixed(3).padStart(9)} s ${(row.renderMsNorm / 1000).toFixed(3).padStart(14)} s ` +
          `${(row.audioSec / (row.renderMsNorm / 1000)).toFixed(2).padStart(9)}× ${row.controlMs.toFixed(1).padStart(10)}  ${row.n}`
      );
    }
    const base = summarise(byArm.baseline);
    console.log("\ndeltas against baseline — raw and load-normalised (total render / inside startRendering):");
    for (const arm of keys.slice(1)) {
      const row = summarise(byArm[arm]);
      console.log(
        `  ${arm.padEnd(18)} total ${((row.renderMs - base.renderMs) / 1000).toFixed(3).padStart(8)} s ` +
          `(norm ${((row.renderMsNorm - base.renderMsNorm) / 1000).toFixed(3).padStart(8)} s),  ` +
          `startRendering ${((row.startRenderingWall - base.startRenderingWall) / 1000).toFixed(3).padStart(8)} s ` +
          `(norm ${((row.startRenderingWallNorm - base.startRenderingWallNorm) / 1000).toFixed(3).padStart(8)} s)`
      );
    }
  } else if (MODE === "mcp") {
    const samples = [];
    for (let i = 0; i < RUNS; i += 1) {
      const wallStart = performance.now();
      const result = await page.evaluate(IN_PAGE_MCP, { genreId: GENRE, bars: BARS });
      const wallMs = performance.now() - wallStart;
      const file = path.join(os.tmpdir(), `groove-profile-${Date.now()}-${i}.wav`);
      const buffer = Buffer.from(result.base64, "base64");
      const writeStart = performance.now();
      writeFileSync(file, buffer);
      const writeMs = performance.now() - writeStart;
      samples.push({ ...result, wallMs, writeMs });
      console.log(
        `\nrun ${i}: end-to-end ${secs(wallMs)} (page→Node round trip ${round(wallMs - result.base64Ms - (result.phases["meta:totalWall"] ?? 0), 0)} ms), ` +
          `base64 ${round(result.base64Ms, 0)} ms, Node write ${round(writeMs, 1)} ms, ${(result.bytes / 1024).toFixed(0)} KiB`
      );
      printPhaseTable("  phases", [result]);
    }
    printPhaseTable("end-to-end (all runs)", samples.map((s) => ({ phases: s.phases, renderMs: s.wallMs })));
    console.log(`  median end-to-end: ${secs(median(samples.map((s) => s.wallMs)))}`);
  } else if (MODE === "bars") {
    const rows = [];
    for (const bars of [1, 2, 4, 8]) rows.push({ bars, full: [], silent: [] });
    for (let round = 0; round < RUNS; round += 1) {
      for (const row of rows) {
        row.full.push(await page.evaluate(IN_PAGE_RATE_SWEEP, { genreId: GENRE, bars: row.bars, sampleRate: 44100, channels: 2, silent: false }));
        row.silent.push(await page.evaluate(IN_PAGE_RATE_SWEEP, { genreId: GENRE, bars: row.bars, sampleRate: 44100, channels: 2, silent: true }));
      }
    }
    const referenceControl = median(rows.flatMap((r) => [...r.full, ...r.silent].map((s) => s.controlMs)));
    console.log(`\nreference control render: ${referenceControl.toFixed(1)} ms`);
    console.log("\n  bars  steps   audio s   full render s   ×realtime   silent render s   silent ×realtime");
    for (const row of rows) {
      const norm = (samples) => median(samples.map((x) => x.renderMs * (referenceControl / x.controlMs)));
      const fullMs = norm(row.full);
      const silentMs = norm(row.silent);
      const audioSec = row.full[0].audioSec;
      console.log(
        `  ${String(row.bars).padStart(4)}  ${String(row.bars * (fixture.totalSteps / fixture.bars)).padStart(5)}  ` +
          `${audioSec.toFixed(2).padStart(8)}  ${(fullMs / 1000).toFixed(3).padStart(14)}  ${(audioSec / (fullMs / 1000)).toFixed(2).padStart(9)}×  ` +
          `${(silentMs / 1000).toFixed(3).padStart(15)}  ${(audioSec / (silentMs / 1000)).toFixed(2).padStart(15)}×`
      );
    }
  } else if (MODE === "cpu") {
    const cpuMs = async (pid) => {
      const stat = (await import("node:fs")).readFileSync(`/proc/${pid}/stat`, "utf8");
      const after = stat.slice(stat.lastIndexOf(")") + 2).split(" ");
      return (Number(after[11]) + Number(after[12])) * (1000 / 100);
    };
    const fs = await import("node:fs");
    const ppidOf = (pid) => {
      const stat = fs.readFileSync(`/proc/${pid}/stat`, "utf8");
      return Number(stat.slice(stat.lastIndexOf(")") + 2).split(" ")[1]);
    };
    const isRenderer = (pid) => {
      try {
        return fs.readFileSync(`/proc/${pid}/cmdline`, "utf8").includes("--type=renderer");
      } catch {
        return false;
      }
    };
    const allPids = () => fs.readdirSync("/proc").filter((n) => /^\d+$/.test(n)).map(Number);
    const descendants = [process.pid, ...allPids().filter((pid) => {
      try {
        return ppidOf(pid) === process.pid;
      } catch {
        return false;
      }
    })];
    let targetPid = null;
    for (const root of descendants) {
      const stack = [root];
      while (stack.length && !targetPid) {
        const pid = stack.pop();
        if (isRenderer(pid)) targetPid = pid;
        else for (const child of allPids()) {
          try {
            if (ppidOf(child) === pid) stack.push(child);
          } catch {
            /* gone */
          }
        }
      }
      if (targetPid) break;
    }
    if (!targetPid) throw new Error("could not find this run's renderer process");
    console.log(`\nrenderer pid ${targetPid}`);
    for (const arm of ["silent", "only-kick", "baseline"]) {
      const before = await cpuMs(targetPid);
      const result = await page.evaluate(IN_PAGE_ABLATE, { genreId: GENRE, bars: BARS, arm });
      const after = await cpuMs(targetPid);
      console.log(
        `  ${arm.padEnd(12)} wall ${(result.renderMs / 1000).toFixed(2)} s, process CPU ${((after - before) / 1000).toFixed(2)} s ` +
          `⇒ ${(((after - before) / result.renderMs) * 100).toFixed(0)}% of one core`
      );
    }
  } else if (MODE === "sweep") {
    const configs = [{ sampleRate: 44100, channels: 2 }, { sampleRate: 44100, channels: 1 }, { sampleRate: 8000, channels: 2 }, { sampleRate: 8000, channels: 1 }];
    const cells = [];
    for (const config of configs) for (const silent of [false, true]) cells.push({ ...config, silent, samples: [] });
    for (let round = 0; round < RUNS; round += 1) {
      for (const cell of cells) {
        cell.samples.push(await page.evaluate(IN_PAGE_RATE_SWEEP, { genreId: GENRE, bars: BARS, sampleRate: cell.sampleRate, channels: cell.channels, silent: cell.silent }));
      }
    }
    const referenceControl = median(cells.flatMap((c) => c.samples.map((s) => s.controlMs)));
    console.log(`\nreference control render: ${referenceControl.toFixed(1)} ms`);
    console.log("\n  rate   ch  voices   audio s   raw render s   load-normalised s   ×realtime");
    for (const cell of cells) {
      const ms = median(cell.samples.map((x) => x.renderMs * (referenceControl / x.controlMs)));
      const audioSec = cell.samples[0].audioSec;
      console.log(
        `  ${String(cell.sampleRate).padStart(5)}  ${cell.channels}   ${(cell.silent ? "silent" : "full").padEnd(6)}  ` +
          `${audioSec.toFixed(2).padStart(7)}  ${(median(cell.samples.map((x) => x.renderMs)) / 1000).toFixed(3).padStart(13)}  ` +
          `${(ms / 1000).toFixed(3).padStart(18)}  ${(audioSec / (ms / 1000)).toFixed(2).padStart(9)}×`
      );
    }
  } else if (MODE === "analysis") {
    for (let i = 0; i < RUNS; i += 1) {
      const result = await page.evaluate(IN_PAGE_ANALYSIS, { genreId: GENRE, bars: BARS });
      console.log(
        `\nrun ${i}: ${result.audioSec.toFixed(2)} s audio at ${result.sampleRate} Hz × ${result.channels}ch in ${secs(result.renderMs)} ` +
          `(${(result.audioSec / (result.renderMs / 1000)).toFixed(1)}× realtime)`
      );
      printPhaseTable("  phases", [result]);
    }
  } else {
    const measured = await page.evaluate(IN_PAGE_RENDER, { genreId: GENRE, bars: BARS, runs: RUNS, mode: MODE });
    console.log(
      `\ndevice: ${measured.device.userAgent}\n  hardwareConcurrency=${measured.device.hardwareConcurrency} deviceMemory=${measured.device.deviceMemory}`
    );
    for (const sample of measured.results) {
      console.log(
        `\nrun ${sample.run}: ${round(sample.audioSec, 2)} s audio (${sample.frames} frames @ ${sample.sampleRate} Hz × ${sample.channels}ch), ` +
          `${sample.channels === 2 ? "stereo" : "mono"}`
      );
      console.log(
        `  end to end  ${secs(sample.renderMs)} raw (load probe ${sample.controlMs.toFixed(1)} ms)  = ` +
          `${(sample.audioSec / (sample.renderMs / 1000)).toFixed(1)}× realtime   ` +
          `(of which startRendering ${secs(sample.phases["meta:startRenderingWall"] ?? 0)})`
      );
      console.log(`  WAV encode  ${round(sample.encodeMs, 1)} ms  → ${(sample.bytes / 1024).toFixed(0)} KiB`);
      const meta = sample.meta ?? {};
      console.log(
        `  graph: rate ${meta.sampleRate} Hz × ${meta.channels}ch, ${meta.lengthInSamples} frames, reverb decay ${meta.reverbDecaySec} s ` +
          `⇒ impulse ${meta.reverbImpulseFrames} frames (${(Number(meta.reverbImpulseFrames) / Number(meta.sampleRate)).toFixed(2)} s), ` +
          `${meta.reverbImpulseBuilds} build(s), limiter ${meta.limiterKind}`
      );
      printPhaseTable("  phases", [sample]);
    }
    const referenceControl = median(measured.results.map((r) => r.controlMs));
    const norm = measured.results.map((r) => r.renderMs * (referenceControl / r.controlMs));
    console.log(
      `\nload-normalised end to end (reference control ${referenceControl.toFixed(1)} ms): median ${secs(median(norm))}, ` +
        `all runs: ${norm.map((v) => (v / 1000).toFixed(3)).join(" / ")} s`
    );
    console.log(
      `  load-normalised startRendering: median ${secs(
        median(measured.results.map((r) => (r.phases["meta:startRenderingWall"] ?? 0) * (referenceControl / r.controlMs)))
      )}`
    );
    const medianEnd = median(measured.results.map((r) => r.renderMs));
    console.log(
      `\nmedian end to end: ${secs(medianEnd)}; median inside startRendering: ${secs(
        median(measured.results.map((r) => r.phases["meta:startRenderingWall"] ?? 0))
      )}; median audio ${round(median(measured.results.map((r) => r.audioSec)), 2)} s ⇒ ` +
        `${(median(measured.results.map((r) => r.audioSec)) / (medianEnd / 1000)).toFixed(1)}× realtime`
    );
    console.log(`load average at end: ${(await import("node:fs")).readFileSync("/proc/loadavg", "utf8").trim()}`);
  }
  if (OUT) {
    writeFileSync(OUT, JSON.stringify({ fixture, mode: MODE, runs: RUNS, genre: GENRE, bars: BARS }, null, 2));
    console.log(`\nwrote ${OUT}`);
  }
  await browser.close().catch(() => {});
  server.kill("SIGTERM");
}
main().catch((error) => {
  console.error(error);
  server.kill("SIGTERM");
  process.exit(1);
});
