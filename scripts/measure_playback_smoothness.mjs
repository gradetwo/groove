import http from "node:http";
import path from "node:path";
import fs from "node:fs";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const playwright = require("playwright");
const ROOT = process.cwd();
const argv = process.argv.slice(2);
const argValue = (flag, fallback) => {
  const i = argv.indexOf(flag);
  return i !== -1 && argv[i + 1] ? argv[i + 1] : fallback;
};
const SECONDS = Number(argValue("--seconds", "6"));
const ONLY = argValue("--target", null);
const MIME = {
  ".html": "text/html",
  ".js": "text/javascript",
  ".css": "text/css",
  ".json": "application/json",
  ".png": "image/png",
  ".svg": "image/svg+xml",
  ".ico": "image/x-icon",
  ".woff2": "font/woff2",
  ".wasm": "application/wasm",
};
const server = http.createServer((req, res) => {
  const rel = req.url.split("?")[0] === "/" ? "/index.html" : req.url.split("?")[0];
  const file = path.join(ROOT, "dist", rel);
  if (!file.startsWith(path.join(ROOT, "dist")) || !fs.existsSync(file)) {
    res.writeHead(404);
    res.end();
    return;
  }
  res.writeHead(200, { "content-type": MIME[path.extname(file)] ?? "application/octet-stream" });
  fs.createReadStream(file).pipe(res);
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const port = server.address().port;
const TARGETS = [["desktop", 1440, 900, null], ["portrait", 390, 664, playwright.devices["iPhone 14"]], ["landscape", 844, 390, playwright.devices["iPhone 14"]]];
const browser = await playwright.chromium.launch({ args: ["--no-sandbox", "--autoplay-policy=no-user-gesture-required"] });
for (const [label, width, height, device] of ONLY ? TARGETS.filter((t) => t[0] === ONLY) : TARGETS) {
  const context = await browser.newContext({ ...(device ?? {}) });
  await context.addInitScript(() => {
    try {
      localStorage.setItem("groove_onboarding_completed", "true");
localStorage.setItem("groove_audio_started", "1");
    } catch {
      /* disabled */
    }
  });
  const page = await context.newPage();
  await page.setViewportSize({ width, height });
  await page.goto(`http://127.0.0.1:${port}/?tab=studio`, { waitUntil: "domcontentloaded" });
  const FIRST_SCREEN =
    "[data-testid='audio-start-gate'], [data-testid='first-run-prompt'], [data-testid='new-project-panel-v2'], [data-testid='arrangement-view-v2']";
  await page.waitForSelector(FIRST_SCREEN, { state: "attached", timeout: 45000 }).catch(() => null);
  if (await page.$("[data-testid='audio-start-gate']")) {
    await page.click("[data-testid='audio-start-button']", { force: true }).catch(() => {});
    await page.waitForSelector("[data-testid='audio-start-gate']", { state: "detached", timeout: 20000 }).catch(() => null);
  }
  if (await page.$("[data-testid='first-run-prompt']")) {
    await page.click("[data-testid='first-run-prompt-dismiss']", { force: true }).catch(() => {});
    await page.waitForSelector("[data-testid='first-run-prompt']", { state: "detached", timeout: 20000 }).catch(() => null);
  }
  await page .waitForSelector("[data-testid='new-project-panel-v2'], [data-testid='arrangement-view-v2']", { state: "attached", timeout: 45000 })
    .catch(() => null);
  if (await page.$("[data-testid='new-project-panel-v2']")) {
    await page.evaluate(() => document.querySelector("[data-testid='template-drums-bass']")?.click());
    await page
      .waitForFunction(() => document.querySelector("[data-testid='template-drums-bass']")?.getAttribute("aria-pressed") === "true", { timeout: 5000 })
      .catch(() => null);
    await page.waitForTimeout(150);
    await page.evaluate(() => document.querySelector("[data-testid='new-project-create']")?.click());
  }
  try {
    await page.waitForSelector("[data-testid='arrangement-view-v2']", { timeout: 30000 });
  } catch {
    console.log(`\n### ${label}: the arrangement did not render`);
    await context.close();
    continue;
  }
  const playSelectors = ["[data-testid='arrangement-play']", "[data-testid='transport-play']", "[data-testid='play-button']", "[aria-label*='Play']", "[title*='Play']"];
  let started = false;
  for (const sel of playSelectors) {
    const el = await page.$(sel);
    if (!el) continue;
    try {
      await el.click({ timeout: 3000 });
      started = true;
      break;
    } catch {
      /* try the next one */
    }
  }
  if (!started) {
    console.log(`\n### ${label}: no transport play control found`);
    await context.close();
    continue;
  }
  const sample = await page.evaluate(async (seconds) => {
    const frames = [];
    const longTasks = [];
    const steps = [];
    let scrollEvents = 0;
    let scrollPx = 0;
    const scroller = document.querySelector(".custom-sequencer-scroll");
    let lastLeft = scroller ? scroller.scrollLeft : 0;
    if (scroller) {
      scroller.addEventListener(
        "scroll",
        () => {
          scrollEvents += 1;
          scrollPx += Math.abs(scroller.scrollLeft - lastLeft);
          lastLeft = scroller.scrollLeft;
        },
        { passive: true }
      );
    }
    try {
      const obs = new PerformanceObserver((list) => {
        for (const entry of list.getEntries()) longTasks.push(Math.round(entry.duration));
      });
      obs.observe({ entryTypes: ["longtask"] });
    } catch {
      /* unsupported */
    }
    const readStep = () => {
      const head = document.querySelector("[data-testid='arrangement-playhead']");
      const zoom = document.querySelector("[data-testid='arrangement-zoom-value']");
      if (!head || !zoom) return null;
      const perBar = Number(zoom.textContent);
      if (!Number.isFinite(perBar) || perBar <= 0) return null;
      const px = Number.parseFloat(head.style.left || "0");
      if (!Number.isFinite(px)) return null;
      return Math.round((px / perBar) * 16);
    };
    const t0 = performance.now();
    let last = t0;
    const frameAt = [];
    await new Promise((resolve) => {
      const tick = () => {
        const now = performance.now();
        const dt = now - last;
        frames.push(dt);
        frameAt.push({ t: Math.round(now - t0), dt: Math.round(dt * 10) / 10 });
        last = now;
        const s = readStep();
        if (s !== null) steps.push({ t: now - t0, step: s });
        if (now - t0 < seconds * 1000) requestAnimationFrame(tick);
        else resolve();
      };
      requestAnimationFrame(tick);
    });
    const worstFrames = [...frameAt].sort((a, b) => b.dt - a.dt).slice(0, 5);
    let latency = null;
    try {
      const probe = new AudioContext();
      if (probe.state !== "running") await probe.resume().catch(() => {});
      latency = {
        baseLatencyMs: Math.round((probe.baseLatency ?? 0) * 1000 * 100) / 100,
        outputLatencyMs: Math.round((probe.outputLatency ?? 0) * 1000 * 100) / 100,
        sampleRate: probe.sampleRate,
        state: probe.state,
      };
      await probe.close();
    } catch {
      /* no Web Audio in this context */
    }
    frames.sort((a, b) => a - b);
    const at = (p) => frames.length ? Math.round(frames[Math.min(frames.length - 1, Math.floor(frames.length * p))] * 10) / 10 : null;
    let advances = 0;
    let missed = 0;
    for (let i = 1; i < steps.length; i += 1) {
      const d = steps[i].step - steps[i - 1].step;
      if (d === 1 || d < -1) advances += 1;
      else if (d > 1) {
        advances += 1;
        missed += d - 1;
      }
    }
    return {
      frames: frames.length,
      frameP50: at(0.5),
      frameP95: at(0.95),
      frameWorst: frames.length ? Math.round(frames[frames.length - 1] * 10) / 10 : null,
      over32: frames.filter((f) => f > 32).length,
      over50: frames.filter((f) => f > 50).length,
      longTaskCount: longTasks.length,
      longTaskWorst: longTasks.length ? Math.max(...longTasks) : 0,
      longTaskTotal: longTasks.reduce((a, b) => a + b, 0),
      stepAdvances: advances,
      stepRateHz: Math.round((advances / seconds) * 100) / 100,
      missedSteps: missed,
      distinctSteps: new Set(steps.map((s) => s.step)).size,
      scrollEvents,
      scrollPx: Math.round(scrollPx),
      latency,
      worstFrames,
    };
  }, SECONDS);
  const bpm = await page.evaluate(() => {
    const tempo = document.querySelector("[data-testid='arrangement-tempo']");
    const el = tempo ?? document.querySelector("[data-testid='tempo-readout'], [data-testid='tempo-value']");
    const m = el ? (el.textContent || el.value || "").match(/\d+(\.\d+)?/) : null;
    return m ? Number(m[0]) : null;
  });
  console.log(`\n### ${label} (${SECONDS}s of playback) bpm=${bpm ?? "?"}`);
  console.log(`  frames=${sample.frames}  p50=${sample.frameP50}ms  p95=${sample.frameP95}ms  worst=${sample.frameWorst}ms`);
  console.log(`  frames >32ms=${sample.over32}  >50ms=${sample.over50}  longtasks=${sample.longTaskCount} (worst ${sample.longTaskWorst}ms, total ${sample.longTaskTotal}ms)`);
  console.log(`  playhead: ${sample.stepAdvances} step advances over the window -> ${sample.stepRateHz} steps/s (${sample.distinctSteps} distinct steps seen, ${sample.missedSteps} missed by the sampler)`);
  console.log(`  scroll: ${sample.scrollEvents} events / ${sample.scrollPx}px over ${SECONDS}s (auto-follow)`);
  console.log(
    `  worst frames: ${sample.worstFrames.map((f) => `${f.dt}ms @ t=${f.t}ms`).join(", ")}`
  );
  if (sample.latency) {
    console.log(
      `  audio latency: base=${sample.latency.baseLatencyMs}ms output=${sample.latency.outputLatencyMs}ms @ ${sample.latency.sampleRate}Hz ` +
        `-> playhead lead = ${Math.round((sample.latency.baseLatencyMs + sample.latency.outputLatencyMs) * 100) / 100}ms (+ limiter lookahead)`
    );
  }
  if (bpm) {
    const expected = (bpm / 60) * 4;
    console.log(`  expected ~${Math.round(expected * 100) / 100} steps/s at ${bpm} BPM 4/4 -> ${
      sample.stepRateHz ? (Math.abs(sample.stepRateHz - expected) / expected < 0.15 ? "IN PHASE" : "DRIFT") : "no data"
    }`);
  }
  await context.close();
}
await browser.close();
server.close();
