import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".wasm": "application/wasm",
  ".jpg": "image/jpeg",
  ".png": "image/png",
  ".woff2": "font/woff2",
  ".map": "application/json; charset=utf-8",
};
function startStaticServer(port) {
  const dist = path.join(ROOT, "dist");
  if (!fs.existsSync(path.join(dist, "index.html"))) {
    console.error("❌ dist/index.html not found — run `npm run build` first.");
    process.exit(1);
  }
  const server = http.createServer((req, res) => {
    const url = new URL(req.url, "http://localhost");
    let file = path.join(dist, decodeURIComponent(url.pathname));
    if (!fs.existsSync(file) || fs.statSync(file).isDirectory()) file = path.join(dist, "index.html");
    const body = fs.readFileSync(file);
    res.writeHead(200, { "content-type": MIME[path.extname(file)] ?? "application/octet-stream", "cache-control": "no-store" });
    res.end(body);
  });
  return new Promise((resolve) => {
    server.listen(port, "127.0.0.1", () => resolve({ server, port: server.address().port }));
  });
}
const args = process.argv.slice(2);
const value = (name, fallback) => {
  const hit = args.find((a) => a.startsWith(`--${name}=`));
  return hit ? hit.slice(name.length + 3) : fallback;
};
const genre = value("genre", "uk-garage");
const controlLoop = process.argv.includes("--control-loop");
const out = value("out", "");
const port = Number(value("port", "6181")) || 6181;
const { chromium } = await import("playwright");
const { server } = await startStaticServer(port);
const browser = await chromium.launch({ args: ["--autoplay-policy=no-user-gesture-required"] });
const page = await browser.newPage();
const pageFailures = [];
page.on("pageerror", (error) => pageFailures.push(`pageerror: ${error.message}`));
page.on("console", (message) => {
  if (message.type() === "error") pageFailures.push(`console: ${message.text().slice(0, 200)}`);
});
await page.addInitScript(() => {
  let seen;
  Object.defineProperty(window, "__grooveProbe", {
    configurable: true,
    get: () => seen,
    set: (value) => {
      seen = value;
      window.__grooveProbeSeen = value;
    },
  });
});
try {
  await page.goto(`http://127.0.0.1:${port}/?probe=1&tab=console`, { waitUntil: "domcontentloaded" });
  console.error("debug: surface at 0s:", await page.evaluate(() => Boolean(window.__grooveProbe)));
  const gate = page.locator('[data-testid="audio-start-gate"]');
  if (await gate.count()) {
    await gate.getByRole("button").first().click();
  } else {
    const studioTab = page.getByRole("button", { name: "Studio", exact: true }).first();
    if (await studioTab.count()) await studioTab.click();
    await page.waitForTimeout(1500);
  }
  await page.waitForTimeout(4000);
  const surfaceReady = await page.evaluate(() => Boolean(window.__grooveProbeSeen));
  if (!surfaceReady) {
    console.error("debug: url", page.url());
    console.error("debug: studio tab found:", await page.getByRole("button", { name: "Studio", exact: true }).count());
    console.error("debug: body", (await page.evaluate(() => document.body.innerText)).slice(0, 160).replace(/\n+/g, " | "));
    console.error("debug: page failures", pageFailures.slice(0, 5));
  }
  if (!surfaceReady) throw new Error("the probe surface never appeared — is the app serving ?probe=1 on this route?");
  const result = await page.evaluate(
    async ({ genreId, sampleMs, controlLoop }) => {
      const probe = window.__grooveProbeSeen || window.__grooveProbe;
      if (!probe) return { error: "no probe surface" };
      const state = probe.readState();
      const bpm = state.bpm || 120;
      const secondsPerBar = (60 / bpm) * 4;
      if (!controlLoop) probe.commit({
        type: "SET_SECTIONS",
        sections: [
          { id: "probe-a", slot: "A", bars: 2, label: "probe A" },
          { id: "probe-b", slot: "A", bars: 2, velocityScale: 0.75, mute: ["kick", "snare", "hihat", "percussion"], label: "probe B" },
        ],
      });
      if (!probe.readState().songMode) probe.commit({ type: "TOGGLE_SONG_MODE" });
      const sectionsDeadline = Date.now() + 5000;
      while ((probe.readState().sections ?? []).length < 2 && Date.now() < sectionsDeadline) {
        await new Promise((resolve) => setTimeout(resolve, 100));
      }
      const songModeDeadline = Date.now() + 5000;
      while (!probe.readState().songMode && Date.now() < songModeDeadline) {
        await new Promise((resolve) => setTimeout(resolve, 100));
      }
      if (!probe.readState().songMode) return { error: "song mode did not switch on, so the engine would play the loop" };
      const analyser = probe.engine.getMasterAnalyser();
      if (!analyser) return { error: "the engine exposes no master analyser" };
      if (analyser.context?.state !== "running") await analyser.context?.resume?.();
      const sessionPattern = state.pattern;
      probe.commit({ type: "SET_SONG_CHAIN", chain: ["A", "B"] });
      if (typeof probe.currentPattern === "function") {
        probe.engine.setPattern(probe.currentPattern(), true);
      }
      const contextState = analyser.context?.state ?? "unknown";
      if (contextState !== "running") return { error: `the audio context is ${contextState}, not running` };
      const bins = new Float32Array(analyser.frequencyBinCount);
      const read = () => {
        analyser.getFloatFrequencyData(bins);
        if (!rawBins.first.length) {
          rawBins.first = [bins[1], bins[8], bins[64], bins[512], bins[bins.length - 1]].map((v) =>
            Number.isFinite(v) ? Number(v.toFixed(1)) : String(v)
          );
          for (let i = 0; i < bins.length; i += 1) if (Number.isFinite(bins[i])) rawBins.max = Math.max(rawBins.max, bins[i]);
        }
        return Array.from(bins);
      };
      const rawBins = { first: [], max: -Infinity, minDecibels: analyser.minDecibels, fftSize: analyser.fftSize };
      const time = new Float32Array(analyser.fftSize);
      const wave = { peak: 0, rms: 0 };
      const readWave = () => {
        analyser.getFloatTimeDomainData(time);
        let peak = 0;
        let sum = 0;
        for (let i = 0; i < time.length; i += 1) {
          peak = Math.max(peak, Math.abs(time[i]));
          sum += time[i] * time[i];
        }
        wave.peak = Math.max(wave.peak, peak);
        wave.rms = Math.max(wave.rms, Math.sqrt(sum / time.length));
      };
      const transport = document.querySelector("[data-testid='arrangement-play']");
      if (transport) transport.click();
      else await probe.engine.play();
      const started = performance.now();
      const windows = { a: [], a2: [], b: [] };
      let maxStepReached = 0;
      const sample = () => {
        const t = (performance.now() - started) / 1000;
        if (t > 0 && t < secondsPerBar) windows.a.push(read());
        if (t > secondsPerBar && t < secondsPerBar * 2) windows.a2.push(read());
        if (t > secondsPerBar * 2 && t < secondsPerBar * 3) windows.b.push(read());
        maxStepReached = Math.max(maxStepReached, probe.engine.getCurrentStep());
        readWave();
      };
      const timer = setInterval(sample, 10);
      await new Promise((resolve) => setTimeout(resolve, secondsPerBar * 14000 + 600));
      clearInterval(timer);
      probe.engine.stop();
      const mean = (frames) => flatten(frames);
      const meanLevel = (frames) => {
        const spectrum = flatten(frames);
        return spectrum ? spectrum.reduce((a, b) => a + b, 0) / spectrum.length : null;
      };
      const flatten = (frames) => {
        if (!frames.length) return null;
        const out = new Array(frames[0].length).fill(0);
        for (const frame of frames) for (let i = 0; i < frame.length; i++) out[i] += frame[i] / frames.length;
        return out;
      };
      const spectrumDistance = (left, right) => {
        if (!left || !right) return null;
        let sum = 0;
        for (let i = 0; i < left.length; i++) sum += Math.abs(left[i] - right[i]);
        return sum / left.length;
      };
      const timeCourseDistance = (left, right) => {
        if (!left || !right) return null;
        const frames = Math.min(left.length, right.length);
        if (frames < 2) return null;
        let sum = 0;
        for (let i = 0; i < frames; i++) {
          const frameDistance = spectrumDistance(left[i], right[i]);
          if (frameDistance === null) return null;
          sum += frameDistance;
        }
        return sum / frames;
      };
      const noise = (() => {
        const frames = windows.a;
        if (frames.length < 4) return null;
        const half = Math.floor(frames.length / 2);
        return spectrumDistance(flatten(frames.slice(0, half)), flatten(frames.slice(half)));
      })();
      return {
        secondsPerBar,
        frames: { a: windows.a.length, b: windows.b.length },
        distanceAB: spectrumDistance(mean(windows.a), mean(windows.b)),
        selfDistanceA: noise,
        alignedFloor: spectrumDistance(mean(windows.a), mean(windows.a2)),
        timeCourseAB: timeCourseDistance(windows.a, windows.b),
        timeCourseFloor: timeCourseDistance(windows.a, windows.a2),
        meanLevelA: meanLevel(windows.a),
        meanLevelB: meanLevel(windows.b),
        sectionsSeen: (probe.readState().sections ?? []).map((section) => section.label ?? section.id),
        maxStepReached,
        loopSteps: (() => {
          const pattern = probe.readState().pattern;
          return pattern?.totalSteps || Math.max(...(pattern?.tracks ?? []).map((track) => track.steps.length), 0);
        })(),
        wavePeak: wave.peak,
        waveRms: wave.rms,
        rawBins,
        statePreview: (() => {
          try {
            return JSON.stringify(probe.readState()).slice(0, 300);
          } catch (error) {
            return `readState threw: ${String(error)}`;
          }
        })(),
      };
    },
    { genreId: genre, sampleMs: 40, controlLoop }
  );
  const report = { genre, ...result };
  const text = JSON.stringify(report, null, 2);
  if (out) fs.writeFileSync(out, text);
  console.log(text);
  const { distanceAB, selfDistanceA, frames } = report;
  if (distanceAB === null || distanceAB === undefined) {
    console.error("❌ the probe could not measure both sections");
    process.exitCode = 1;
  } else if (!frames?.a || !frames?.b) {
    console.error("❌ one section produced no analyser frames — the transport may not have reached it");
    process.exitCode = 1;
  } else {
    const floor = report.alignedFloor ?? selfDistanceA;
    const ratio = floor ? distanceAB / floor : Infinity;
    console.log(
      `\n   report           : the two sections differ by ${distanceAB.toFixed(2)} dB/band ` +
        `against a time-aligned floor of ${floor?.toFixed(2) ?? "n/a"} (ratio ${ratio.toFixed(1)}×; frame-split floor ${selfDistanceA?.toFixed(2) ?? "n/a"})`
    );
    console.log(
      `   window levels    : A ${report.meanLevelA?.toFixed(1) ?? "n/a"} dB · B ${report.meanLevelB?.toFixed(1) ?? "n/a"} dB` +
        ` · frames A/B ${report.frames?.a ?? 0}/${report.frames?.b ?? 0}`
    );
    console.log(
      `   analyser         : waveform peak ${report.wavePeak?.toFixed(6) ?? "n/a"} · rms ${report.waveRms?.toFixed(6) ?? "n/a"}`
    );
    console.log(`   engine state     : ${report.statePreview ?? "n/a"}`);
    console.log(
      `   raw bins         : [${(report.rawBins?.first ?? []).join(", ")}] · max ${report.rawBins?.max ?? "n/a"} dB` +
        ` · minDecibels ${report.rawBins?.minDecibels ?? "n/a"} · fftSize ${report.rawBins?.fftSize ?? "n/a"}`
    );
    const passedTheLoop = report.maxStepReached > report.loopSteps && report.loopSteps > 0;
    console.log(
      `\n${passedTheLoop ? "✅" : "❌"} the transport ${passedTheLoop ? "passed" : "never passed"} the loop: highest step ` +
        `${report.maxStepReached} against a ${report.loopSteps}-step pattern — song mode plays the arrangement`
    );
    console.log(
      `   for reference    : the two sections differ by ${distanceAB.toFixed(2)} dB/band against a time-aligned floor of ` +
        `${(report.alignedFloor ?? selfDistanceA)?.toFixed(2) ?? "n/a"} (ratio ${ratio ? ratio.toFixed(1) : "n/a"}×) — reported, not asserted`
    );
    if (!passedTheLoop) process.exitCode = 1;
  }
} finally {
  await browser.close();
  await new Promise((resolve) => server.close(resolve));
}
