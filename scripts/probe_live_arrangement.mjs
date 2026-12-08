import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
const require = createRequire(import.meta.url);
const playwright = require("playwright");
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const asJson = process.argv.includes("--json");
const SAMPLE_MS = Number(
  (process.argv.find((a) => a.startsWith("--sample-ms=")) ?? "--sample-ms=40000").split("=")[1]
);
if (!fs.existsSync(path.join(ROOT, "dist", "index.html"))) {
  console.error("❌ dist/index.html is missing — build first (`npm run build`)");
  process.exit(1);
}
const MIME = {
  ".html": "text/html",
  ".js": "text/javascript",
  ".css": "text/css",
  ".json": "application/json",
  ".wasm": "application/wasm",
  ".wav": "audio/wav",
  ".mp3": "audio/mpeg",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ico": "image/x-icon",
};
const server = http.createServer((req, res) => {
  const url = new URL(req.url, `http://127.0.0.1`);
  const rel = url.pathname === "/" ? "index.html" : url.pathname.replace(/^\//, "");
  const file = path.join(ROOT, "dist", rel);
  if (!file.startsWith(path.join(ROOT, "dist")) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
    res.writeHead(404).end("not found");
    return;
  }
  res.writeHead(200, { "content-type": MIME[path.extname(file)] ?? "application/octet-stream" });
  fs.createReadStream(file).pipe(res);
});
await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
const fail = async (message) => {
  console.error(`❌ ${message}`);
  await browser.close();
  server.close();
  process.exit(1);
};
const browser = await playwright.chromium.launch({ args: ["--no-sandbox", "--autoplay-policy=no-user-gesture-required"] });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
await page.addInitScript(() => {
  try {
    localStorage.setItem("groove_onboarding_completed", "true");
localStorage.setItem("groove_audio_started", "1");
    localStorage.removeItem("groove_project_v1");
  } catch {
    /* disabled */
  }
});
await page.goto(`http://127.0.0.1:${server.address().port}/?tab=studio&probe=1`, { waitUntil: "domcontentloaded" });
try {
  await page.waitForSelector("[data-testid='new-project-panel-v2']", { timeout: 30000 });
  await page.click("[data-testid='template-drums-bass']").catch(() => {});
  await page.click("[data-testid='new-project-create']");
  await page.waitForSelector("[data-testid='arrangement-view-v2']", { timeout: 30000 });
} catch {
  await fail("the studio toolbar never rendered");
}
await page.waitForSelector("[data-testid='arrangement-form-club']", { timeout: 10000 });
await page.click("[data-testid='arrangement-form-club']");
const hook = await page.evaluate(() => Boolean(window.__grooveProbe));
if (!hook) await fail("?probe=1 did not install the probe surface — the engine is unreachable, so nothing can be heard");
const gate = page.locator("[data-testid='audio-start-gate']");
if (await gate.count()) await gate.getByRole("button").first().click();
else {
  const studioTab = page.getByRole("button", { name: "Studio", exact: true }).first();
  if (await studioTab.count()) await studioTab.click();
  await page.waitForTimeout(1500);
}
await page.waitForTimeout(4000);
const surfaceReady = await page.evaluate(() => Boolean(window.__grooveProbeSeen) || Boolean(window.__grooveProbe?.engine));
if (!surfaceReady) {
  console.error("debug: url", page.url());
  console.error("debug: body", (await page.evaluate(() => document.body.innerText)).slice(0, 160).replace(/\n+/g, " | "));
  await fail("the probe surface never appeared on this route — nothing can be measured");
}
const measured = await page.evaluate(
  async ({ sampleMs }) => {
    const probe = window.__grooveProbeSeen ?? window.__grooveProbe;
    const play = document.querySelector("[data-testid='arrangement-play']");
    if (!play) throw new Error("the arrangement has no play control on this route");
    play.click();
    const waitStarted = Date.now();
    let startStep = null;
    while (Date.now() - waitStarted < 15000) {
      if (probe.engine.getIsPlaying()) {
        if (startStep === null) startStep = probe.engine.getCurrentStep();
        else if (probe.engine.getCurrentStep() !== startStep) break;
      }
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    const analyser = probe.engine.getMasterAnalyser();
    if (!analyser) throw new Error("the master analyser is not available");
    if (analyser.context?.state !== "running") await analyser.context?.resume?.();
    const frames = new Float32Array(analyser.fftSize);
    const samples = [];
    const started = Date.now();
    let wraps = 0;
    let previousStep = null;
    while (Date.now() - started < sampleMs) {
      analyser.getFloatTimeDomainData(frames);
      let sum = 0;
      for (let i = 0; i < frames.length; i += 1) sum += frames[i] * frames[i];
      const step = probe.engine.getCurrentStep();
      if (previousStep !== null && step < previousStep) wraps += 1;
      previousStep = step;
      samples.push({ at: Date.now() - started, rms: Math.sqrt(sum / frames.length), step, playing: probe.engine.getIsPlaying() });
      await new Promise((resolve) => setTimeout(resolve, 150));
    }
    probe.engine.stop();
    return { samples, wraps, playing: samples.some((sample) => sample.playing) };
  },
  { sampleMs: SAMPLE_MS }
);
const STEPS_PER_BAR = 16;
const maxStepSeen = Math.max(0, ...measured.samples.map((sample) => sample.step));
const barsSeen = Math.floor(maxStepSeen / STEPS_PER_BAR) + 1;
const median = (values) => {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
};
const barOf = (sample) => Math.floor(sample.step / STEPS_PER_BAR);
const bars = new Map();
for (const sample of measured.samples) {
  const key = barOf(sample);
  if (!bars.has(key)) bars.set(key, []);
  bars.get(key).push(sample.rms);
}
const barLevels = [...bars.entries()]
  .sort((a, b) => a[0] - b[0])
  .map(([bar, values]) => ({ bar, level: median(values), samples: values.length }));
const dropouts = measured.samples.filter((sample) => sample.rms === 0).length;
const dropoutPct = (dropouts / Math.max(1, measured.samples.length)) * 100;
const first = barLevels[0];
const loudest = barLevels.reduce((best, entry) => (entry.level > best.level ? entry : best), first ?? { bar: 0, level: 0 });
const early = first ? first.level : 0;
const late = loudest.level;
const risePct = early > 0 ? ((late - early) / early) * 100 : 0;
const peakRms = measured.samples.reduce((best, sample) => Math.max(best, sample.rms), 0);
const unmeasured = peakRms === 0 || barLevels.length < 2;
const summary = {
  barsSeen,
  maxStep: maxStepSeen,
  wraps: measured.wraps,
  peakRms: Number(peakRms.toExponential(3)),
  samples: measured.samples.length,
  earlyRms: Number(early.toExponential(3)),
  lateRms: Number(late.toExponential(3)),
  risePct: Number(risePct.toFixed(1)),
  playing: measured.playing,
  barLevels: barLevels.map((entry) => ({ bar: entry.bar, level: Number(entry.level.toExponential(3)) })),
  dropouts,
  dropoutPct: Number(dropoutPct.toFixed(1)),
  unmeasured,
};
if (!measured.playing) await fail("the transport never started — nothing was measured");
if (measured.maxStep <= 0 && measured.wraps === 0) {
  await fail("the transport never advanced: the step stayed at 0 for the whole window, so nothing was played");
}
if (barLevels.length < 2) {
  await fail(
    `unmeasured: the window covered ${barLevels.length} bar(s) — the per-bar comparison needs at least two, and a short ` +
      `window is a probe setting rather than a finding about the app`
  );
}
if (unmeasured) {
  await fail(
    `unmeasured: the platform dropped out (${dropouts} zero-level samples, ${dropoutPct.toFixed(1)} %) or the ` +
      `transport only reached ${barLevels.length} bar(s) — this says nothing about the mix`
  );
}
if (peakRms === 0) {
  await fail("the master analyser was silent for the whole window, so the arrangement produced no audio at all");
}
if (asJson) {
  console.log(JSON.stringify(summary, null, 1));
} else {
  console.log(
    `✅ Live arrangement: step reached ${summary.maxStep} over ` +
      `${summary.barsSeen} bar(s) seen (${summary.wraps} wrap(s)), level ${summary.earlyRms} → ${summary.lateRms} (+${summary.risePct} %) over ` +
      `${(SAMPLE_MS / 1000).toFixed(0)}s of playback`
  );
}
await browser.close();
server.close();
