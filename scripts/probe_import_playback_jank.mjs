import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
const require = createRequire(import.meta.url);
const { chromium } = require("playwright");
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const argv = process.argv.slice(2);
const arg = (flag, fallback) => {
  const hit = argv.find((a) => a.startsWith(`--${flag}=`));
  if (hit) return hit.slice(flag.length + 3);
  return argv.includes(`--${flag}`) ? true : fallback;
};
const FILE = String(arg("file", "/home/crow/music/midi-corpus/midi/敢当.mid"));
const SEC = Number(arg("sec", 15));
const TEMPLATE = String(arg("template", "template-blank"));
const AS_JSON = Boolean(arg("json", false));
const ARMS = String(arg("arms", "synth,sampler")).split(",").filter(Boolean);
if (!fs.existsSync(path.join(ROOT, "dist", "index.html"))) {
  console.error("❌ dist/index.html is missing — build first (`npm run build`)");
  process.exit(1);
}
if (FILE !== "none" && !fs.existsSync(FILE)) {
  console.error(`❌ no MIDI at ${FILE} — pass --file=<path.mid>, or --file=none for the blank-template control`);
  process.exit(1);
}
const MIME = {
  ".html": "text/html",
  ".js": "text/javascript",
  ".css": "text/css",
  ".json": "application/json",
  ".wasm": "application/wasm",
  ".wav": "audio/wav",
  ".flac": "audio/flac",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ico": "image/x-icon",
};
const DIST_ROOT = path.resolve(ROOT, "dist");
const server = http.createServer((req, res) => {
  const raw = (req.url || "/").split("?")[0];
  const rel = (raw === "/" ? "index.html" : raw).replace(/^\/+/, "");
  const file = path.resolve(DIST_ROOT, rel);
  if (file !== DIST_ROOT && !file.startsWith(DIST_ROOT + path.sep)) {
    res.writeHead(403).end("forbidden");
    return;
  }
  if (!fs.existsSync(file) || fs.statSync(file).isDirectory()) {
    if (path.extname(file) !== "" && fs.existsSync(file + ".html") === false) {
      res.writeHead(404).end("not found");
      return;
    }
    res.writeHead(200, { "content-type": "text/html" });
    fs.createReadStream(path.join(ROOT, "dist", "index.html")).pipe(res);
    return;
  }
  res.writeHead(200, { "content-type": MIME[path.extname(file)] ?? "application/octet-stream" });
  fs.createReadStream(file).pipe(res);
});
await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
const BASE = `http://127.0.0.1:${server.address().port}`;
const stats = (values) => {
  if (values.length === 0) return { n: 0 };
  const sorted = values.slice().sort((a, b) => a - b);
  const at = (q) => +sorted[Math.min(sorted.length - 1, Math.ceil((q / 100) * sorted.length) - 1)].toFixed(1);
  return { n: sorted.length, p50: at(50), p95: at(95), max: +Math.max(...sorted).toFixed(1) };
};
function INIT() {
  const P = (window.__P = { longtasks: [] });
  try {
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) P.longtasks.push({ start: +entry.startTime.toFixed(1), dur: +entry.duration.toFixed(1) });
    }).observe({ type: "longtask", buffered: true });
  } catch {
    /* no long-task observer (old engine): the other readings still stand */
  }
  window.__health = () => {
    const engine = window.__grooveProbe?.engine;
    const scheduler = engine?.getSchedulerHealth?.() ?? null;
    return { ...(scheduler ?? {}), isPlaying: engine?.getIsPlaying?.() ?? null, state: engine?.audioContext?.state ?? null, seam: Boolean(window.__grooveProbe) };
  };
  window.__window = (seconds) =>
    new Promise((resolve) => {
      const intervals = [];
      const health = [];
      let firstSoundMs = null;
      let last = performance.now();
      const t0 = last;
      let lastSample = -1e9;
      const frame = (t) => {
        intervals.push(+(t - last).toFixed(2));
        last = t;
        if (t - lastSample > 400) {
          lastSample = t;
          const h = window.__health();
          health.push({ t: +(t - t0).toFixed(1), ...h });
          if (firstSoundMs === null && ((h.queuedSteps ?? 0) > 0 || h.isPlaying === true)) firstSoundMs = +(t - t0).toFixed(1);
        }
        if ((t - t0) / 1000 < seconds) requestAnimationFrame(frame);
        else resolve({ intervals: intervals.slice(1), health, firstSoundMs });
      };
      requestAnimationFrame(frame);
    });
}
const browser = await chromium.launch({ headless: true, args: ["--no-sandbox", "--disable-extensions", "--autoplay-policy=no-user-gesture-required", "--disable-background-timer-throttling"] });
const results = [];
for (const arm of ARMS) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", (error) => errors.push(String(error.message).slice(0, 200)));
  await page.addInitScript(() => {
    try {
      localStorage.setItem("groove_onboarding_completed", "true");
      localStorage.setItem("groove_audio_started", "1");
    } catch {
      /* storage disabled */
    }
  });
  await page.addInitScript(INIT);
  const record = { arm, file: FILE === "none" ? null : path.basename(FILE), load1: +os.loadavg()[0].toFixed(2) };
  try {
    await page.goto(`${BASE}/new?probe=1`, { waitUntil: "domcontentloaded", timeout: 90000 });
    await page.waitForFunction(() => !document.getElementById("bs"), null, { timeout: 90000 });
    await page.waitForSelector('[data-testid="new-project-panel-v2"]', { timeout: 90000 });
    await page.waitForTimeout(2000);
    await page.click(`[data-testid="${TEMPLATE}"]`, { force: true });
    await page.waitForTimeout(1200);
    await page.click('[data-testid="new-project-create"]', { force: true });
    await page.waitForSelector('[data-testid="arrangement-import-input"]', { state: "attached", timeout: 90000 });
    await page.waitForTimeout(2000);
    if (FILE !== "none") {
      const picked = Date.now();
      await page.setInputFiles('[data-testid="arrangement-import-input"]', FILE);
      await page.waitForSelector('[data-testid="import-instrument-mapping"]', { timeout: 180000 });
      record.ms_pick_to_dialog = Date.now() - picked;
      const parts = await page.$$('[data-testid^="import-mapping-select-"]');
      if (arm === "sampler") {
        const first = await page.$eval('[data-testid^="import-mapping-select-"]', (select) =>
          [...select.options].map((option) => option.value).find((value) => value !== "") ?? null
        );
        if (first === null) throw new Error("the mapping dialog offered no recorded instrument to choose");
        for (const select of parts) await select.selectOption(first);
        await page.click('[data-testid="import-mapping-confirm"]', { force: true });
      } else {
        await page.click('[data-testid="import-mapping-skip"]', { force: true });
      }
    }
    await page.waitForFunction(
      () => {
        const grid = document.querySelector('[data-testid="arrangement-grid"]');
        return grid ? grid.querySelectorAll("*").length > 80 : false;
      },
      null,
      { timeout: 60000 }
    );
    record.kinds = await page.$$eval('[data-testid^="track-kind-"]', (nodes) => nodes.map((node) => node.value));
    const idle = await page.evaluate(() => window.__window(3));
    record.idleFps = +((idle.intervals.length - 1) / (idle.intervals.reduce((a, b) => a + b, 0) / 1000)).toFixed(2);
    await page.evaluate(() => {
      window.__P.longtasks.length = 0;
    });
    const windowPromise = page.evaluate((seconds) => window.__window(seconds), SEC);
    await page.waitForTimeout(300);
    await page.click('[data-testid="arrangement-play"]', { force: true });
    const measured = await windowPromise;
    const after = await page.evaluate(() => ({ longtasks: window.__P.longtasks, health: window.__health() }));
    record.ms_play_to_engine = measured.firstSoundMs;
    record.raf = {
      ...stats(measured.intervals),
      over50: measured.intervals.filter((value) => value > 50).length,
      overBudgetPct: +((100 * measured.intervals.filter((value) => value > 16.7).length) / Math.max(1, measured.intervals.length)).toFixed(1),
      fps: +((measured.intervals.length - 1) / (measured.intervals.reduce((a, b) => a + b, 0) / 1000)).toFixed(2),
    };
    record.longtasks = {
      n: after.longtasks.length,
      totalMs: +after.longtasks.reduce((total, entry) => total + entry.dur, 0).toFixed(1),
      worstMs: after.longtasks.length ? +Math.max(...after.longtasks.map((entry) => entry.dur)).toFixed(1) : 0,
      over200: after.longtasks.filter((entry) => entry.dur > 200).length,
    };
    const readable = measured.health.filter((sample) => sample.seam && sample.droppedSteps !== undefined);
    record.droppedSteps =
      readable.length > 1 ? (readable[readable.length - 1].droppedSteps ?? 0) - (readable[0].droppedSteps ?? 0) : null;
    record.droppedStepsNote = record.droppedSteps === null ? "unreadable: the ?probe=1 seam did not install on this route" : null;
    record.seam = Boolean(after.health.seam);
    record.pageErrors = errors;
  } catch (error) {
    record.error = String(error.message).slice(0, 300);
  }
  results.push(record);
  await context.close();
}
await browser.close();
server.close();
for (const record of results) {
  console.log(
    `${String(record.arm).padEnd(8)} ${String(record.error ? "—" : (record.kinds ?? []).join(",")).padEnd(24)} ` +
      `fps=${String(record.raf?.fps ?? "-").padStart(5)} p50=${String(record.raf?.p50 ?? "-").padStart(6)} ` +
      `p95=${String(record.raf?.p95 ?? "-").padStart(6)} max=${String(record.raf?.max ?? "-").padStart(8)} ` +
      `over50=${String(record.raf?.over50 ?? "-").padStart(3)} fpsIdle=${String(record.idleFps ?? "-").padStart(5)} ` +
      `LT=${String(record.longtasks?.n ?? "-")}/${String(record.longtasks?.totalMs ?? "-")}/${String(record.longtasks?.worstMs ?? "-")}ms ` +
      `dropped=${record.droppedSteps === null ? "unreadable" : String(record.droppedSteps).padStart(3)} ` +
      `load=${record.load1}${record.error ? " ERR=" + record.error : ""}`
  );
  if (record.droppedStepsNote) console.log(`         ⚠️ ${record.droppedStepsNote}`);
}
if (AS_JSON) console.log(JSON.stringify(results, null, 1));
const worst = Math.max(...results.map((record) => record.longtasks?.worstMs ?? 0));
console.log(
  `\n${worst > 1000 ? "❌" : "✓"} worst long task ${worst} ms — one browser, one arm at a time; the corpus is read in place and nothing is copied.` +
    `\n   This is a probe, not a gate: the frame rate moves with the machine's load, so it is not in the CI job.` +
    `\n   The deterministic criterion behind it is src/test/sfzProgramParsedOnce.test.ts.`
);
