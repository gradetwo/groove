#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import { spawn } from "node:child_process";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const ROOT = process.cwd();
function loadPlaywright() {
  try {
    return require("playwright");
  } catch (primaryError) {
    const extraPath = process.env.PLAYWRIGHT_MODULE_PATH;
    if (extraPath) {
      try {
        return createRequire(path.join(extraPath, "noop.js"))("playwright");
      } catch {
        /* fall through */
      }
    }
    console.error(`❌ Could not load Playwright: ${primaryError.message}`);
    process.exit(1);
  }
}
const { chromium } = loadPlaywright();
const argv = process.argv.slice(2);
const argValue = (flag, fallback) => {
  const inline = argv.find((a) => a.startsWith(`${flag}=`));
  if (inline) return inline.slice(flag.length + 1);
  const i = argv.indexOf(flag);
  return i !== -1 && argv[i + 1] ? argv[i + 1] : fallback;
};
const genreId = argValue("--genre", "heavy-metal");
const voiceCounts = (argValue("--voices", "4,8,12,16") || "") .split(",")
  .map((s) => Number(s.trim()))
  .filter((n) => Number.isFinite(n) && n > 0);
const holdMs = Math.max(4000, Number(argValue("--hold", "6000")) || 6000);
const POST_WARMUP_MS = Number(argValue("--post-warmup", "2600")) || 2600;
const settleMs = Math.max(200, Number(argValue("--settle", "700")) || 700);
const port = Number(argValue("--port", process.env.PORT || "3170")) || 3170;
const requestedMax = Number(argValue("--polyphony", "32")) || 32;
const isSubsetRun = argv.some((a) => a.startsWith("--voices") || a.startsWith("--genre"));
const outPath = path.resolve(ROOT, argValue("--out", isSubsetRun ? "scripts/gs1.load.partial.json" : "scripts/gs1.load.baseline.json"));
const OVER_LOAD_THRESHOLD = 0.35;
function waitForServer(url, timeoutMs = 60000) {
  const started = Date.now();
  return new Promise((resolve, reject) => {
    const tick = async () => {
      try {
        const response = await fetch(url);
        if (response.ok) return resolve();
      } catch {
        /* not up yet */
      }
      if (Date.now() - started > timeoutMs) return reject(new Error(`dev server did not start: ${url}`));
      setTimeout(tick, 300);
    };
    tick();
  });
}
console.log("===============================================================");
console.log("  🎹 GS-1 INTEGRATION BUDGET (E2 load + E3 headroom)");
console.log("===============================================================");
console.log(
  `  genre ${genreId} · voices ${voiceCounts.join(", ")} · hold ${holdMs} ms (stats after ${POST_WARMUP_MS} ms) · port ${port}`
);
const vite = spawn("npx", ["vite", "--port", String(port), "--strictPort"], { cwd: ROOT, stdio: ["ignore", "pipe", "pipe"] });
let viteLog = "";
vite.stdout.on("data", (d) => {
  viteLog += String(d);
});
vite.stderr.on("data", (d) => {
  viteLog += String(d);
});
let browser = null;
const stop = () => {
  try {
    browser?.close();
  } catch {
    /* best effort */
  }
  try {
    vite.kill("SIGTERM");
  } catch {
    /* best effort */
  }
};
process.on("exit", stop);
try {
  const base = `http://127.0.0.1:${port}`;
  await waitForServer(base);
  browser = await chromium.launch({ args: ["--autoplay-policy=no-user-gesture-required", "--disable-features=AudioServiceOutOfProcess", "--use-fake-device-for-media-stream"] });
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();
  await page.addInitScript(() => {
    const Original = window.AudioContext;
    window.__gs1probe = { contexts: [], samples: [] };
    // eslint-disable-next-line no-undef
    window.AudioContext = class extends Original {
      constructor(...args) {
        super(...args);
        window.__gs1probe.contexts.push(this);
      }
    };
  });
  const errors = [];
  page.on("pageerror", (error) => errors.push(String(error)));
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text());
  });
  await page.goto(`${base}/studio?genre=${encodeURIComponent(genreId)}`, { waitUntil: "domcontentloaded" });
  const play = page.locator('button[aria-label="Play / Pause"]');
  await play.waitFor({ state: "visible", timeout: 30000 });
  await play.click();
  await page.waitForTimeout(settleMs);
  const engineState = await page.evaluate(() => {
    const contexts = window.__gs1probe?.contexts ?? [];
    const ctx = contexts.find((c) => c.state === "running") ?? contexts[0] ?? null;
    window.__gs1probe.ctx = ctx;
    return { contexts: contexts.length, state: ctx?.state ?? "none", sampleRate: ctx?.sampleRate ?? 0 };
  });
  console.log(
    `  app engine: ${engineState.contexts} context(s), using state=${engineState.state} @ ${engineState.sampleRate} Hz`
  );
  if (!engineState.contexts || engineState.state !== "running") {
    throw new Error(
      `the studio's AudioContext never reached "running" (contexts=${engineState.contexts}, state=${engineState.state})`
    );
  }
  const results = [];
  for (const voices of voiceCounts) {
    const measured = await page.evaluate(
      async ({ voices: wanted, holdMs: hold, requestedMax: maxPoly, postWarmupMs }) => {
        const [{ createGs1Host }, params] = await Promise.all([import("/src/audio/gs1/Gs1Host.ts"), import("/vendor/gs1/src/audio/params.ts")]);
        const ctx = window.__gs1probe.ctx;
        const t0 = performance.now();
        const host = await createGs1Host({ context: ctx, maxPolyphony: maxPoly });
        const ready = await host.ready;
        const loadMs = performance.now() - t0;
        host.output.connect(ctx.destination);
        const pitches = [48, 55, 60, 64, 67, 72, 76, 79, 84, 88, 91, 96, 100, 103, 108, 112];
        const playing = pitches.slice(0, Math.min(wanted, pitches.length));
        host.node.port.postMessage({ type: "setPolyphony", value: wanted });
        host.setParam(params.Param.OSC1_ON, 1);
        host.setParam(params.Param.OSC1_LEVEL, 0.8);
        host.setParam(params.Param.OSC2_ON, 1);
        host.setParam(params.Param.OSC2_LEVEL, 0.5);
        host.setParam(params.Param.ENV_ATTACK, 0.02);
        host.setParam(params.Param.ENV_SUSTAIN, 1);
        for (const note of playing) host.noteOn(note, 0.7);
        const started = performance.now();
        let overloadEvents = 0;
        let downgradeEvents = 0;
        const offPoly = host.onPolyphony((event) => {
          if (event.reason === "overload") overloadEvents += 1;
          else if (event.reason !== "manual") downgradeEvents += 1;
        });
        const frames = [];
        const off = host.onAnalysis((a) =>
          frames.push({ t: performance.now() - started, load: a.load, voices: a.voices, violations: a.violations, peak: Math.max(a.peakL, a.peakR), truePeak: a.truePeak })
        );
        await new Promise((resolve) => setTimeout(resolve, hold));
        off();
        offPoly();
        const QUANTA_PER_FRAME_MSG = 6;
        const QUANTUM_FRAMES = 128;
        const audioSeconds = (frames.length * QUANTA_PER_FRAME_MSG * QUANTUM_FRAMES) / ctx.sampleRate;
        const realtimeRatio = audioSeconds / (hold / 1000);
        const settled = frames.filter((f) => f.t >= postWarmupMs);
        host.noteOff(999);
        for (const note of playing) host.noteOff(note);
        host.allNotesOff();
        const loads = settled.map((f) => f.load).filter((v) => Number.isFinite(v));
        const sorted = [...loads].sort((a, b) => a - b);
        const pick = (p) => (sorted.length ? sorted[Math.min(sorted.length - 1, Math.floor(p * sorted.length))] : NaN);
        const result = {
          requestedVoices: wanted,
          frames: frames.length,
          settledFrames: settled.length,
          loadMedian: pick(0.5),
          loadP90: pick(0.9),
          loadMax: sorted.length ? sorted[sorted.length - 1] : NaN,
          peakMax: settled.reduce((m, f) => Math.max(m, f.peak), 0),
          truePeakMax: settled.reduce((m, f) => Math.max(m, f.truePeak), 0),
          voicesMax: settled.reduce((m, f) => Math.max(m, f.voices), 0),
          allocViolations: settled.reduce((m, f) => Math.max(m, f.violations), 0),
          realtimeRatio,
          overloadEvents,
          downgradeEvents,
          polyphonyDowngrades: 0,
          variant: host.variant,
          abi: ready.abi,
          loadSetupMs: ready && loadMs,
        };
        host.dispose();
        return result;
      },
      { voices, holdMs, requestedMax, postWarmupMs: POST_WARMUP_MS }
    );
    const downgrades = await page.evaluate(() => window.__gs1probe.downgrades ?? 0);
    measured.polyphonyDowngrades = downgrades;
    results.push(measured);
    console.log(
      `  voices ${String(voices).padStart(2)} → load median ${measured.loadMedian.toFixed(3)}  p90 ${measured.loadP90.toFixed(3)}  max ${measured.loadMax.toFixed(3)}` +
        `  (${measured.settledFrames}/${measured.frames} settled frames)  voices seen ${measured.voicesMax}` +
        `  peak ${measured.peakMax.toFixed(3)}  viol ${measured.allocViolations}  variant ${measured.variant}  abi ${measured.abi}`
    );
  }
  await play.click().catch(() => {});
  const judged = results.map((r) => ({
    voices: r.requestedVoices,
    voicesHeard: r.voicesMax,
    sustainedP90: r.loadP90,
    realtimeRatio: r.realtimeRatio,
    overloadEvents: r.overloadEvents,
    overThreshold: Boolean(r.overloadEvents > 0 || r.realtimeRatio < 0.9 || r.loadP90 > OVER_LOAD_THRESHOLD),
  }));
  const worst = [...judged].sort((a, b) => b.sustainedP90 - a.sustainedP90)[0] ?? null;
  const firstOver = judged.find((r) => r.overThreshold) ?? null;
  const decision = {
    threshold: OVER_LOAD_THRESHOLD,
    firstOverThresholdVoices: firstOver?.voices ?? null,
    worstSustainedP90: worst?.sustainedP90 ?? null,
    worstSustainedP90Voices: worst?.voices ?? null,
    judged,
    verdict:
      firstOver === null
        ? "chords-and-lead-viable-at-tested-polyphony"
        : `cap-gs1-polyphony-below-${firstOver.voices}-voices`,
  };
  const report = {
    generatedBy: "scripts/measure_gs1_load.mjs",
    generatedAt: new Date().toISOString(),
    subset: isSubsetRun,
    genre: genreId,
    holdMs,
    settleMs,
    postWarmupMs: POST_WARMUP_MS,
    warmupMs: 2000,
    appContext: engineState,
    loadThreshold: OVER_LOAD_THRESHOLD,
    decision,
    results,
    pageErrors: errors.slice(0, 10),
    path: "live AudioContext via Playwright + Vite dev server; the app's own AudioEngine playing through the studio UI, plus one GS-1 host on the same context",
  };
  fs.writeFileSync(outPath, `${JSON.stringify(report, null, 2)}\n`);
  console.log("\n---------------------------------------------------------------");
  console.log(
    `  worst sustained p90: ${decision.worstSustainedP90?.toFixed(3)} at ${decision.worstSustainedP90Voices} voices`
  );
  console.log(`  first over ${OVER_LOAD_THRESHOLD}     : ${decision.firstOverThresholdVoices ?? "never"} voices`);
  console.log(`  plan threshold     : ${OVER_LOAD_THRESHOLD}`);
  console.log(`  verdict            : ${decision.verdict}`);
  if (errors.length) console.log(`  page errors        : ${errors.length} (first: ${errors[0].slice(0, 120)})`);
  console.log(`  report             : ${path.relative(ROOT, outPath)}`);
  console.log("===============================================================");
} catch (error) {
  console.error(`❌ GS-1 load measurement failed: ${error?.stack || error}`);
  if (viteLog) console.error(viteLog.slice(-2000));
  process.exitCode = 1;
} finally {
  stop();
}
