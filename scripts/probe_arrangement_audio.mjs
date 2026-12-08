#!/usr/bin/env node
import http from "node:http";
import path from "node:path";
import fs from "node:fs";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const playwright = require("playwright");
const ROOT = process.cwd();
const argv = process.argv.slice(2);
const asJson = argv.includes("--json");
const only = (argv.find((a) => a.startsWith("--only=")) ?? "").split("=")[1] || undefined;
const laneCounts = (argv.find((a) => a.startsWith("--lanes=")) ?? "").split("=")[1];
const laneCount = laneCounts ? Number(laneCounts) : undefined;
const genreId = (argv.find((a) => a.startsWith("--genre=")) ?? "--genre=chicago-house").split("=")[1];
const port = Number((argv.find((a) => a.startsWith("--port=")) ?? "--port=3188").split("=")[1]);
const rampSpec = (argv.find((a) => a.startsWith("--ramp=")) ?? "--ramp=0.25,1").split("=")[1];
const RAMP = rampSpec .split(",")
  .map((value) => Number(value))
  .filter((value) => Number.isFinite(value) && value > 0);
const rampPair = RAMP.length === 2 ? RAMP : [0.5, 1];
if (!fs.existsSync(path.join(ROOT, "node_modules", "vite", "bin", "vite.js"))) {
  console.error("❌ No node_modules — run `npm ci` first.");
  process.exit(1);
}
const { chromium } = require("playwright");
const viteBin = path.join(ROOT, "node_modules/vite/bin/vite.js");
const server = require("node:child_process").spawn(process.execPath, [viteBin, "--port", String(port), "--strictPort"], { cwd: ROOT, stdio: ["ignore", "pipe", "pipe"] });
server.stderr.on("data", () => {});
process.on("exit", () => {
  try {
    server.kill("SIGTERM");
  } catch {
    /* already gone */
  }
});
const base = `http://127.0.0.1:${port}`;
const waitForServer = async () => {
  for (let i = 0; i < 120; i++) {
    try {
      const res = await fetch(base, { signal: AbortSignal.timeout(1000) });
      if (res.ok || res.status === 404) return;
    } catch {
      /* not up yet */
    }
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error("vite did not start");
};
const browser = await chromium.launch({ args: ["--no-sandbox", "--enable-precise-memory-info"] });
const fail = async (message) => {
  console.error(`❌ ${message}`);
  await browser.close().catch(() => {});
  server.kill("SIGTERM");
  process.exit(1);
};
try {
  console.log("probe: waiting for the vite server");
  await waitForServer();
  console.log(`probe: server ready on ${base}`);
  const page = await browser.newPage();
  page.on("console", (msg) => {
    if (/MasterLimiter|Gs1/.test(msg.text())) process.stdout.write(`  [page] ${msg.text()}\n`);
  });
  await page.route("**/__arrangement_probe__.html", (route) =>
    route.fulfill({ contentType: "text/html", body: '<!doctype html><html><head><meta charset="utf-8"></head><body></body></html>' })
  );
  page.on("console", (message) => console.log(`[page] ${message.text()}`));
  page.on("pageerror", (error) => console.log(`[pageerror] ${error.message}`));
  page.on("crash", () => console.log("[crash] the renderer crashed"));
  browser.on("disconnected", () => console.log("[browser] disconnected"));
  if (process.env.PROBE_NO_HEAP === "1") await page.addInitScript(() => { window.__probeNoHeap = true; });
  await page.goto(`${base}/__arrangement_probe__.html`, { waitUntil: "domcontentloaded", timeout: 60000 });
  console.log("probe: page loaded, evaluating");
  const measured = await page.evaluate(async ({ genreId: id, ramp, only, laneCount }) => {
    const [wav, genresModule, mixModule, formsModule, flattenModule, trackUtils, loudness] = await Promise.all([
      import("/src/audio/WavExporter.ts"),
      import("/src/data/genres/index.ts"),
      import("/src/data/genreMix.ts"),
      import("/src/data/arrangementForm.ts"),
      import("/src/data/songFlatten.ts"),
      import("/src/utils/trackUtils.ts"),
      import("/src/test/helpers/loudness.ts"),
    ]);
    const genre = genresModule.ALL_GENRES.find((g) => g.id === id);
    if (!genre) throw new Error(`unknown genre ${id}`);
    const clip = mixModule.patternFromGenre(genre);
    const drumKit = trackUtils.getDefaultDrumKitForGenre(genre);
    const stepsPerPass = clip.totalSteps || clip.tracks?.[0]?.steps?.length || 16;
    const fill = formsModule.fillForTracks(clip.tracks, stepsPerPass);
    const sections = [
      { id: "probe-s1", slot: "A", bars: 2, label: "build", overrides: { velocityRamp: ramp, riser: true } },
      { id: "probe-s2", slot: "A", bars: 2, label: "fill", ...(fill ? { overrides: { fill } } : {}) },
    ];
    const song = {
      id: "probe",
      name: id,
      genreId: id,
      bpm: clip.bpm || genre.default_bpm || 120,
      swing: clip.swing || 0,
      resolution: clip.resolution || "1/16",
      clips: { A: clip, B: clip },
      sections,
      loopRange: null,
    };
    const withoutFill = {
      ...song,
      sections: sections.map((section) =>
        section.overrides?.fill ? { ...section, overrides: { velocityRamp: section.overrides.velocityRamp } } : section
      ),
    };
    const firstNonZeroMs = (channels, sampleRate, floor = 1e-4) => {
      for (let i = 0; i < (channels[0]?.length ?? 0); i += 1) {
        for (const channel of channels) if (Math.abs(channel[i]) > floor) return Number(((i / sampleRate) * 1000).toFixed(3));
      }
      return null;
    };
    const render = async (value, extra = {}) => {
      const buffer = await wav.renderSongOffline(value, { drumKit, loudnessTrimDb: 0, ...extra });
      const channels = [];
      for (let c = 0; c < buffer.numberOfChannels; c++) channels.push(buffer.getChannelData(c));
      return { buffer, channels };
    };
    const highBand = (channels, fromSec, toSec, sampleRate) => {
      const from = Math.max(1, Math.floor(fromSec * sampleRate));
      const to = Math.min(channels[0].length, Math.floor(toSec * sampleRate));
      if (to <= from) return 0;
      let sum = 0;
      let count = 0;
      for (const channel of channels) {
        for (let i = from; i < to; i += 1) {
          const difference = channel[i] - channel[i - 1];
          sum += difference * difference;
          count += 1;
        }
      }
      return count ? Math.sqrt(sum / count) : 0;
    };
    const rms = (channels, fromSec, toSec, sampleRate) => {
      const from = Math.max(0, Math.floor(fromSec * sampleRate));
      const to = Math.min(channels[0].length, Math.floor(toSec * sampleRate));
      let sum = 0;
      let count = 0;
      for (const channel of channels) {
        for (let i = from; i < to; i++) {
          sum += channel[i] * channel[i];
          count += 1;
        }
      }
      return count ? Math.sqrt(sum / count) : 0;
    };
    const measureLaneCurve = async () => {
      try {
        const lane = (index) => ({ track_id: "audio", name: `lane-${index}`, sample: { assetId: "probe-impulse" } });
        const points = [];
        const short = [sections[0]];
const memory = typeof performance !== "undefined" && !window.__probeNoHeap ? performance.memory : undefined;
        for (const count of laneCount === undefined ? [1, 4, 16, 64] : [laneCount]) {
          const value = {
            ...song,
            id: `lanes-${count}`,
            clips: { A: { ...clip, tracks: Array.from({ length: count }, (_, index) => lane(index)) } },
            sections: short,
          };
          console.log(`lane curve: rendering ${count} lane(s)`);
          let peakHeapBytes = memory ? memory.usedJSHeapSize : undefined;
          const sampler = memory ? setInterval(() => { peakHeapBytes = Math.max(peakHeapBytes, memory.usedJSHeapSize); }, 10) : undefined;
          const started = performance.now();
          const { buffer } = await render(value);
          const seconds = Number(((performance.now() - started) / 1000).toFixed(4));
          if (sampler !== undefined) clearInterval(sampler);
          if (memory) peakHeapBytes = Math.max(peakHeapBytes, memory.usedJSHeapSize);
          const point = { lanes: count, seconds, frames: buffer.length, ...(peakHeapBytes === undefined ? {} : { peakHeapMB: Number((peakHeapBytes / (1024 * 1024)).toFixed(1)) }) };
          points.push(point);
          console.log(`LANE_CURVE ${JSON.stringify(point)}`);
        }
        return { points, memory: Boolean(memory), note: "time and sampled heap; the heap reading is a lower bound (sampled every 10ms during the render), Chromium-only, and page-wide rather than the render alone. Time is wall clock inside the browser." };
      } catch (error) {
        return { error: error && error.message ? error.message : String(error) };
      }
    };
    if (only === "smoke") {
      const started = performance.now();
      const { buffer } = await render(song);
      return { only, smoke: { seconds: Number(((performance.now() - started) / 1000).toFixed(4)), frames: buffer.length, channels: buffer.numberOfChannels, sampleRate: buffer.sampleRate } };
    }
    if (only === "lane") return { only, renderLaneCurve: await measureLaneCurve() };
    const withFill = await render(song);
    const control = await render(withoutFill);
    const loop = await render({ ...song, sections: [{ id: "probe-loop", slot: "A", bars: 2 }] });
    const textureLaneIds = (tracks) =>
      tracks
        .filter((track) =>
          /(^|[^a-z])(fx|riser|texture|sweep|noise)([^a-z]|$)/.test(`${track.track_id ?? ""} ${track.name ?? ""}`)
        )
        .map((track) => track.track_id);
    const withoutTextureLane = (source) => {
      const clips = { ...(source.clips ?? {}) };
      for (const [slot, pattern] of Object.entries(clips)) {
        if (!pattern?.tracks) continue;
        const drop = new Set(textureLaneIds(pattern.tracks));
        if (drop.size === 0) continue;
        clips[slot] = { ...pattern, tracks: pattern.tracks.filter((track) => !drop.has(track.track_id)) };
      }
      return { ...source, clips };
    };
    const noTexture = await render(withoutTextureLane(song));
    const metrics = await import("/src/audio/analysisMetrics.ts");
    const discontinuities = (channels, rate) => metrics.clickAnalysis(channels, rate).count;
    const jumpSong = { ...song, sections: [{ id: "probe-jump-a", slot: "A", bars: 2 }, { id: "probe-jump-b", slot: "A", bars: 2, mute: ["kick", "snare", "hihat", "percussion"] }] };
    const withRack = await render(jumpSong);
    const withoutRack = await render(jumpSong, { bypassFxRack: true });
    const latency = {
      withRackMs: firstNonZeroMs(withRack.channels, withRack.buffer.sampleRate),
      withoutRackMs: firstNonZeroMs(withoutRack.channels, withoutRack.buffer.sampleRate),
      sampleRate: withRack.buffer.sampleRate,
    };
    const renderProfile = only && only !== "renderProfile" ? { skipped: true } : await (async () => {
      try {
        const seconds = 4;
        const rate = 44100;
        const frames = Math.round(seconds * rate);
        const startedFlatten = performance.now();
        const flattened = flattenModule.flattenSong(song);
        const flattenSeconds = (performance.now() - startedFlatten) / 1000;
        const context = new OfflineAudioContext(2, frames, rate);
        const startedRender = performance.now();
        await context.startRendering();
        const emptyRenderSeconds = (performance.now() - startedRender) / 1000;
        return {
          seconds,
          emptyRenderSeconds: Number(emptyRenderSeconds.toFixed(4)),
          flattenSeconds: Number(flattenSeconds.toFixed(4)),
          flattenBars: flattened.totalBars ?? null,
          flattenSteps: flattened.totalSteps ?? null,
          // The WAV encode is deliberately **not** reported as measured: the version that was here built a Blob of raw float samples and called it an encode, which is
          // not what the renderer does. What the renderer's own encode costs is part of the remainder, and the remainder is where an unmeasured number is supposed to be.
        };
      } catch (error) {
        return { error: String(error && error.message ? error.message : error) };
      }
    })();
    const renderSplit = only && only !== "renderSplit" ? { skipped: true } : await (async () => {
      try {
        const once = async (extra) => {
          const started = performance.now();
          await render(song, extra);
          return (performance.now() - started) / 1000;
        };
        const measure = async (extra) => {
          const samples = [];
          for (let i = 0; i < 3; i += 1) samples.push(await once(extra));
          const sorted = [...samples].sort((a, b) => a - b);
          return { median: sorted[1], samples: samples.map((value) => Number(value.toFixed(4))) };
        };
        await once({});
        const full = await measure({});
        const withoutRack = await measure({ bypassFxRack: true });
        const withoutMasterKnobs = await measure({ loudnessTrimDb: 0, masterMakeupDb: 0, masterBusCompEnabled: false });
        return {
          fullSeconds: Number(full.median.toFixed(4)),
          fullSamples: full.samples,
          withoutRackSeconds: Number(withoutRack.median.toFixed(4)),
          withoutRackSamples: withoutRack.samples,
          rackSeconds: Number((full.median - withoutRack.median).toFixed(4)),
          remainderSeconds: Number(withoutRack.median.toFixed(4)),
          withoutMasterKnobsSeconds: Number(withoutMasterKnobs.median.toFixed(4)),
          withoutMasterKnobsSamples: withoutMasterKnobs.samples,
          masterKnobsSeconds: Number((full.median - withoutMasterKnobs.median).toFixed(4)),
        };
      } catch (error) {
        return { error: String(error && error.message ? error.message : error) };
      }
    })();
    if (only) console.log(`probe: only ${only}`)
    const renderLaneCurve = only && only !== "renderLaneCurve" ? { skipped: true } : await measureLaneCurve();
    const audioLaneLatency = only && only !== "audioLaneLatency" ? { skipped: true } : await (async () => {
      try {
        const [scheduler, graph] = await Promise.all([import("/src/audio/audioLaneScheduler.ts"), import("/src/audio/browserSampleGraph.ts")]);
        const sampleRate = 44100;
        const atSeconds = 0.5;
        const frames = Math.round(sampleRate * 1);
        const context = new OfflineAudioContext(1, frames, sampleRate);
        const impulse = context.createBuffer(1, 64, sampleRate);
        impulse.getChannelData(0)[0] = 1;
        const asset = { assetId: "probe-impulse", name: "Probe impulse", kind: "one-shot", seconds: 0.01 };
        const expectedSeconds = 0;
        const loader = { load: async () => impulse, decodes: () => 0 };
        const plan = {
          clips: { A: { tracks: [{ track_id: "audio", name: "Probe", sample: { assetId: "probe-impulse" } }] } },
          sections: [{ id: "probe", slot: "A", bars: 1 }],
          boundaries: [0],
          bpm: 120,
        };
        const report = await scheduler.scheduleAudioLaneSamples(plan, loader, graph.browserSampleSink(context, context.destination), 0, [asset]);
        const rendered = await context.startRendering();
        const channel = rendered.getChannelData(0);
        let first = -1;
        for (let i = 0; i < channel.length; i += 1) {
          if (Math.abs(channel[i]) > 1e-4) {
            first = i;
            break;
          }
        }
        return {
          expectedSeconds,
          scheduled: report.scheduled,
          firstNonZeroFrame: first,
          latencyMs: first < 0 ? null : Number((((first / sampleRate) - expectedSeconds) * 1000).toFixed(4)),
          problems: report.problems.length,
        };
      } catch (error) {
        return { error: String(error && error.message ? error.message : error) };
      }
    })();
    const chunking = only && only !== "chunking" ? { skipped: true } : await (async () => {
      try {
        const parts = song.sections ?? [];
        if (parts.length < 2) return { skipped: `only ${parts.length} section(s) in this fixture` };
        const whole = await render(song, {});
        const pieces = [];
        for (let index = 0; index < parts.length; index += 1) {
          const piece = await render(
            { ...song, id: `${song.id}-chunk-${index}`, sections: [parts[index]] },
            {}
          );
          pieces.push(piece.channels);
        }
        const channels = whole.channels.length;
        const wholeSamples = whole.channels[0].length;
        let chunkSamples = 0;
        for (const piece of pieces) chunkSamples += piece[0].length;
        let maxAbsDiff = 0;
        let sumAbsDiff = 0;
        let compared = 0;
        const limit = Math.min(wholeSamples, chunkSamples);
        let at = 0;
        for (const piece of pieces) {
          for (let i = 0; i < piece[0].length && at + i < limit; i += 1) {
            for (let c = 0; c < channels; c += 1) {
              const diff = Math.abs(piece[c][i] - whole.channels[c][at + i]);
              if (diff > maxAbsDiff) maxAbsDiff = diff;
              sumAbsDiff += diff;
              compared += 1;
            }
          }
          at += piece[0].length;
        }
        const masterless = { loudnessTrimDb: 0, masterMakeupDb: 0, masterBusCompEnabled: false };
        const lean = [];
        for (let index = 0; index < parts.length; index += 1) {
          const piece = await render({ ...song, id: `${song.id}-lean-${index}`, sections: [parts[index]] }, masterless);
          lean.push(piece.channels);
        }
        const leanSamples = lean.reduce((sum, piece) => sum + piece[0].length, 0);
        const extra = leanSamples - wholeSamples;
        const tailFrames = parts.length > 1 ? Math.max(0, Math.round(extra / (parts.length - 1))) : 0;
        const kept = lean.map((piece, index) =>
          index === lean.length - 1 ? piece : piece.map((channel) => channel.subarray(0, Math.max(0, channel.length - tailFrames)))
        );
        const keptSamples = kept.reduce((sum, piece) => sum + piece[0].length, 0);
        let leanMax = 0;
        let leanSum = 0;
        let leanCompared = 0;
        let leanAt = 0;
        for (const piece of kept) {
          const frames = Math.min(piece[0].length, Math.max(0, wholeSamples - leanAt));
          for (let i = 0; i < frames; i += 1) {
            for (let c = 0; c < channels; c += 1) {
              const diff = Math.abs(piece[c][i] - whole.channels[c][leanAt + i]);
              if (diff > leanMax) leanMax = diff;
              leanSum += diff;
              leanCompared += 1;
            }
          }
          leanAt += piece[0].length;
        }
        const overlapped = [];
        for (let index = 0; index < parts.length; index += 1) {
          const ownFrames = lean[index][0].length;
          if (index === 0) {
            overlapped.push(lean[index].map((channel) => channel.subarray(0, ownFrames)));
            continue;
          }
          const lead = await render(
            { ...song, id: `${song.id}-lead-${index}`, sections: [parts[index - 1], parts[index]] },
            masterless
          );
          overlapped.push(lead.channels.map((channel) => channel.subarray(Math.max(0, channel.length - ownFrames))));
        }
        const overSamples = overlapped.reduce((sum, piece) => sum + piece[0].length, 0);
        let overMax = 0;
        let overSum = 0;
        let overCompared = 0;
        let overAt = 0;
        for (const piece of overlapped) {
          const frames = Math.min(piece[0].length, Math.max(0, wholeSamples - overAt));
          for (let i = 0; i < frames; i += 1) {
            for (let c = 0; c < channels; c += 1) {
              const diff = Math.abs(piece[c][i] - whole.channels[c][overAt + i]);
              if (diff > overMax) overMax = diff;
              overSum += diff;
              overCompared += 1;
            }
          }
          overAt += piece[0].length;
        }
        const window50 = Math.round(0.05 * (whole.buffer.sampleRate || 44100));
        const segments = { head: { max: 0, sum: 0, n: 0 }, middle: { max: 0, sum: 0, n: 0 }, tail: { max: 0, sum: 0, n: 0 } };
        let segAt = 0;
        for (const piece of lean) {
          const frames = Math.min(piece[0].length, Math.max(0, wholeSamples - segAt));
          for (let i = 0; i < frames; i += 1) {
            const where = i < window50 ? "head" : i >= frames - window50 ? "tail" : "middle";
            for (let c = 0; c < channels; c += 1) {
              const diff = Math.abs(piece[c][i] - whole.channels[c][segAt + i]);
              if (diff > segments[where].max) segments[where].max = diff;
              segments[where].sum += diff;
              segments[where].n += 1;
            }
          }
          segAt += piece[0].length;
        }
        const segmentReport = Object.fromEntries(
          Object.entries(segments).map(([name, value]) => [name, { max: Number(value.max.toExponential(3)), mean: Number((value.sum / Math.max(1, value.n)).toExponential(3)), samples: value.n }])
        );
        return {
          sections: parts.length,
          wholeSamples,
          segments: segmentReport,
          chunkSamples,
          lengthRatio: Number((chunkSamples / Math.max(1, wholeSamples)).toFixed(4)),
          maxAbsDiff: Number(maxAbsDiff.toExponential(3)),
          meanAbsDiff: Number((sumAbsDiff / Math.max(1, compared)).toExponential(3)),
          compared,
          tailFrames,
          leanLengthRatio: Number((keptSamples / Math.max(1, wholeSamples)).toFixed(4)),
          leanMaxAbsDiff: Number(leanMax.toExponential(3)),
          leanMeanAbsDiff: Number((leanSum / Math.max(1, leanCompared)).toExponential(3)),
          leanCompared,
          overlapLengthRatio: Number((overSamples / Math.max(1, wholeSamples)).toFixed(4)),
          overlapMaxAbsDiff: Number(overMax.toExponential(3)),
          overlapMeanAbsDiff: Number((overSum / Math.max(1, overCompared)).toExponential(3)),
          overlapCompared: overCompared,
        };
      } catch (error) {
        return { error: String(error && error.message ? error.message : error) };
      }
    })();
    const kickPhase = only && only !== "kickPhase" ? { skipped: true } : await (async () => {
      const kick = await import("/src/audio/AnatomyKickEngine.ts");
      const sampleRate = 44100;
      const frames = Math.round(sampleRate * 0.5);
      const renderPresets = async (presetIds) => {
        const ctx = new OfflineAudioContext(1, frames, sampleRate);
        const dest = ctx.createGain();
        dest.connect(ctx.destination);
        for (const presetId of presetIds) kick.synthesizeAnatomyKickVoice(ctx, dest, 0, 1, presetId, null);
        const buffer = await ctx.startRendering();
        return buffer.getChannelData(0);
      };
      const toneEnergy = (samples, frequency, ms) => {
        const n = Math.min(samples.length, Math.round((ms / 1000) * sampleRate));
        const coeff = 2 * Math.cos((2 * Math.PI * frequency) / sampleRate);
        let s1 = 0;
        let s2 = 0;
        for (let i = 0; i < n; i += 1) {
          const s0 = samples[i] + coeff * s1 - s2;
          s2 = s1;
          s1 = s0;
        }
        return Math.sqrt(Math.max(0, s1 * s1 + s2 * s2 - coeff * s1 * s2)) / Math.max(1, n);
      };
      const band = (samples) => {
        let sum = 0;
        let count = 0;
        for (let f = 30; f <= 45; f += 1) {
          sum += toneEnergy(samples, f, 60) ** 2;
          count += 1;
        }
        return Math.sqrt(sum / count);
      };
      const A = await renderPresets(["berlin-orphic"]);
      const B = await renderPresets(["somatic-808-gravity"]);
      const AB = await renderPresets(["berlin-orphic", "somatic-808-gravity"]);
      const eA = band(A);
      const eB = band(B);
      const eAB = band(AB);
      const louder = Math.max(eA, eB);
      const ratio = louder > 0 ? eAB / louder : 0;
      const at38 = Math.max(toneEnergy(A, 38, 60), toneEnergy(B, 38, 60));
      return {
        presetA: "berlin-orphic (basePitch 42)",
        presetB: "somatic-808-gravity (basePitch 36)",
        band30to45: { a: eA, b: eB, ab: eAB },
        ratioToLouderDb: Number((20 * Math.log10(Math.max(ratio, 1e-9))).toFixed(2)),
        notch38Db: at38 > 0 ? Number((20 * Math.log10(Math.max(toneEnergy(AB, 38, 60) / at38, 1e-9))).toFixed(2)) : null,
        verdict: ratio < 0.891 ? "cancellation" : ratio > 1.122 ? "reinforcement" : "inconclusive",
      };
    })();
    const withoutFade = await render(jumpSong, { boundaryFadeMs: 0 });
    const withFade = await render(jumpSong, { boundaryFadeMs: 8 });
    const boundaryStep = 32;
    const windowStep = (channels, sampleRate, atSample, ms) => {
      const half = Math.max(1, Math.round((ms / 1000) * sampleRate));
      const from = Math.max(1, atSample - half);
      const to = Math.min(channels[0].length - 1, atSample + half);
      let worst = 0;
      for (const channel of channels) {
        for (let i = from; i <= to; i += 1) worst = Math.max(worst, Math.abs(channel[i] - channel[i - 1]));
      }
      return worst;
    };
    const atBoundary = (result) =>
      Math.round(boundaryStep * (60 / jumpSong.bpm / 4) * result.buffer.sampleRate);
    const smoothSong = { ...jumpSong, sections: [jumpSong.sections[0], { ...jumpSong.sections[0], id: "probe-smooth-b" }] };
    const smoothWithout = await render(smoothSong, { boundaryFadeMs: 0 });
    const smoothWith = await render(smoothSong, { boundaryFadeMs: 8 });
    const flattened = flattenModule.flattenSong(song);
    const bars = sections.reduce((sum, section) => sum + Math.max(1, Math.floor(section.bars)), 0);
    const secondsPerStep = 60 / song.bpm / 4;
    const barSeconds = stepsPerPass * secondsPerStep;
    const onsetCounts = [];
    const meanVelocities = [];
    const lane = flattened.pattern.tracks.find((track) => track.track_id === "snare") ?? flattened.pattern.tracks[0];
    for (let bar = 0; bar < bars; bar += 1) {
      const from = bar * stepsPerPass;
      const to = from + stepsPerPass;
      const steps = (lane.steps ?? []).slice(from, to);
      const velocities = (lane.velocity ?? []).slice(from, to).filter((_, index) => steps[index] > 0);
      onsetCounts.push(steps.filter((step) => step > 0).length);
      meanVelocities.push(velocities.length ? velocities.reduce((a, b) => a + b, 0) / velocities.length : 0);
    }
    const patternVelocity = [];
    for (let bar = 0; bar < bars; bar += 1) {
      const from = bar * stepsPerPass;
      const to = from + stepsPerPass;
      const steps = (lane.steps ?? []).slice(from, to);
      const velocities = (lane.velocity ?? []).slice(from, to).filter((_, index) => steps[index] > 0);
      patternVelocity.push(velocities.length ? velocities.reduce((a, b) => a + b, 0) / velocities.length : 0);
    }
    const sectionsWithFill = sections
      .map((section, index) => ({ section, index }))
      .filter((entry) => entry.section.overrides?.fill);
    const fillBars = sectionsWithFill.map((entry) =>
      sections.slice(0, entry.index).reduce((sum, section) => sum + section.bars, 0) +
      Math.max(1, Math.floor(entry.section.bars)) - 1
    );
    const buildSections = sections
      .map((section, index) => ({ section, index }))
      .filter((entry) => entry.section.overrides?.velocityRamp);
    const riserSpans = sections
      .map((section, index) => ({ section, index }))
      .filter((entry) => entry.section.overrides?.riser)
      .map((entry) => {
        const start = sections.slice(0, entry.index).reduce((sum, section) => sum + section.bars, 0);
        return { start, end: start + Math.max(1, Math.floor(entry.section.bars)) - 1 };
      });
    const buildSpans = buildSections.map((entry) => {
      const start = sections.slice(0, entry.index).reduce((sum, section) => sum + section.bars, 0);
      return { start, end: start + Math.max(1, Math.floor(entry.section.bars)) - 1 };
    });
    return {
      bars,
      patternVelocity: patternVelocity.map((value) => Math.round(value * 10) / 10),
      onsets: onsetCounts,
      meanVelocities: meanVelocities.map((value) => Math.round(value * 10) / 10),
      fillBars,
      buildSpans,
      medianOnsets: [...onsetCounts].sort((a, b) => a - b)[Math.floor(onsetCounts.length / 2)],
      audio: {
        riserBars: riserSpans.flatMap((span) => {
          const out = [];
          for (let bar = span.start; bar < span.end; bar += 1) out.push(bar);
          return out;
        }),
        riserHigh: riserSpans.flatMap((span) => {
          const out = [];
          for (let bar = span.start; bar < span.end; bar += 1) {
            out.push(highBand(withFill.channels, bar * barSeconds, (bar + 1) * barSeconds, withFill.buffer.sampleRate));
          }
          return out;
        }),
        otherHigh: (() => {
          const riser = new Set(
            riserSpans.flatMap((span) => {
              const out = [];
              for (let bar = span.start; bar < span.end; bar += 1) out.push(bar);
              return out;
            })
          );
          const out = [];
          for (let bar = 0; bar < bars; bar += 1) {
            if (riser.has(bar)) continue;
            out.push(highBand(withFill.channels, bar * barSeconds, (bar + 1) * barSeconds, withFill.buffer.sampleRate));
          }
          return out;
        })(),
        textureDelta: (() => {
          const perBar = [];
          for (let bar = 0; bar < bars; bar += 1) {
            const withLane = highBand(withFill.channels, bar * barSeconds, (bar + 1) * barSeconds, withFill.buffer.sampleRate);
            const withoutLane = highBand(noTexture.channels, bar * barSeconds, (bar + 1) * barSeconds, noTexture.buffer.sampleRate);
            perBar.push(withoutLane > 0 ? (withLane / withoutLane - 1) * 100 : 0);
          }
          return { perBar };
        })(),
        boundaryFade: {
          without: discontinuities(withoutFade.channels, withoutFade.buffer.sampleRate),
          with: discontinuities(withFade.channels, withFade.buffer.sampleRate),
          clickWithout: windowStep(withoutFade.channels, withoutFade.buffer.sampleRate, atBoundary(withoutFade), 10),
          clickWith: windowStep(withFade.channels, withFade.buffer.sampleRate, atBoundary(withFade), 10),
          clickSmoothWithout: windowStep(smoothWithout.channels, smoothWithout.buffer.sampleRate, atBoundary(smoothWithout), 10),
          clickSmoothWith: windowStep(smoothWith.channels, smoothWith.buffer.sampleRate, atBoundary(smoothWith), 10),
          ...(control
            ? (() => {
                const sameTwice = { ...song, sections: [song.sections[0], { ...song.sections[0], id: "probe-same" }] };
                return {};
              })()
            : {}),
        },
        latency,
        kickPhase,
        chunking,
        audioLaneLatency,
        renderLaneCurve,
        renderProfile,
        renderSplit,
        seconds: withFill.buffer.duration,
        barSeconds,
        fillRms: fillBars.map((bar) => ({
          withFill: rms(withFill.channels, bar * barSeconds, (bar + 1) * barSeconds, withFill.buffer.sampleRate),
          control: rms(control.channels, bar * barSeconds, (bar + 1) * barSeconds, control.buffer.sampleRate),
          withFillHigh: highBand(withFill.channels, bar * barSeconds, (bar + 1) * barSeconds, withFill.buffer.sampleRate),
          controlHigh: highBand(control.channels, bar * barSeconds, (bar + 1) * barSeconds, control.buffer.sampleRate),
        })),
        songLraLu: loudness.measureLoudnessRange(withFill.channels, withFill.buffer.sampleRate),
        loopLraLu: loudness.measureLoudnessRange(loop.channels, loop.buffer.sampleRate),
        buildRms: buildSpans.map((span) => ({
          first: rms(withFill.channels, span.start * barSeconds, (span.start + 1) * barSeconds, withFill.buffer.sampleRate),
          last: rms(withFill.channels, span.end * barSeconds, (span.end + 1) * barSeconds, withFill.buffer.sampleRate),
        })),
      },
    };
  }, { genreId, ramp: rampPair, only, laneCount });
  if (measured.only === "lane") {
    const curve = measured.renderLaneCurve;
    if (asJson) console.log(JSON.stringify({ renderLaneCurve: curve }, null, 2));
    else if (curve?.error) console.log(`   lane curve       : could not measure (${curve.error})`);
    else if (curve?.points) {
      for (const point of curve.points) {
        const heap = point.peakHeapMB === undefined ? "heap not measurable here" : `peak heap sampled ${point.peakHeapMB} MB`;
        console.log(`   lane curve       : ${point.lanes} lane(s) ${point.seconds}s (${point.frames} frames) · ${heap}`);
      }
      console.log(`                      ${curve.note}`);
    }
    await browser.close().catch(() => {});
    server.kill("SIGTERM");
    process.exit(0);
  }
  const laneCurve = measured.renderLaneCurve;
  if (laneCurve?.error) console.log(`   lane curve       : could not measure (${laneCurve.error})`);
  else if (laneCurve?.points) {
    for (const point of laneCurve.points) {
      const heap = point.peakHeapMB === undefined ? "heap not measurable here" : `peak heap sampled ${point.peakHeapMB} MB`;
      console.log(`   lane curve       : ${point.lanes} lane(s) ${point.seconds}s (${point.frames} frames) · ${heap}`);
    }
    console.log(`                      ${laneCurve.note}`);
  }
  if (!measured.fillBars.length) await fail(`the ${genreId} club form produced no fill — the generator found no lane`);
  if (!measured.buildSpans.length) await fail(`the ${genreId} club form produced no build`);
  for (const bar of measured.fillBars) {
    if (!(measured.onsets[bar] > measured.medianOnsets)) {
      await fail(
        `P1.5: the fill bar (${bar}) has ${measured.onsets[bar]} onsets, the median bar ${measured.medianOnsets}`
      );
    }
  }
  for (const [index, bar] of measured.fillBars.entries()) {
    const entry = measured.audio.fillRms[index];
    if (!(entry.withFillHigh > entry.controlHigh * 1.01)) {
      await fail(
        `the fill is not audible: bar ${bar} high-band ${entry.withFillHigh.toExponential(3)} with it and ` +
          `${entry.controlHigh.toExponential(3)} without (level ${entry.withFill.toExponential(3)} vs ` +
          `${entry.control.toExponential(3)}, ${(((entry.withFill - entry.control) / Math.max(entry.control, 1e-12)) * 100).toFixed(2)} %)`
      );
    }
  }
  {
    const songLra = measured.audio.songLraLu;
    const loopLra = measured.audio.loopLraLu;
    if (!(songLra > loopLra + 1)) {
      await fail(
        `the arrangement does not move more than the loop: song LRA ${songLra.toFixed(2)} LU against the loop's ` +
          `${loopLra.toFixed(2)} LU`
      );
    }
  }
  for (const [index, span] of measured.buildSpans.entries()) {
    const spanPattern = measured.patternVelocity.slice(span.start, span.end + 1);
    if (!(spanPattern[spanPattern.length - 1] >= spanPattern[0] * 1.8)) {
      await fail(
        `the ramp is not in the pattern: bars ${span.start}..${span.end} carry mean velocities ` +
          `${spanPattern.join(" → ")}`
      );
    }
    const { first, last } = measured.audio.buildRms[index];
    if (last < first * 1.15) {
      await fail(
        `the build does not lift the file for ${genreId}: bars ${span.start}..${span.end} render at ` +
          `${first.toExponential(3)} → ` +
          `${last.toExponential(3)}`
      );
    }
  }
  const summary = {
    genre: genreId,
    bars: measured.bars,
    onsetsPerBar: measured.onsets.join(","),
    meanVelocityPerBar: measured.meanVelocities.join(","),
    patternVelocityPerBar: measured.patternVelocity.join(","),
    fillBars: measured.fillBars.join(","),
    fillHighGainPct: measured.audio.fillRms.map((entry) =>
      Number((((entry.withFillHigh - entry.controlHigh) / Math.max(entry.controlHigh, 1e-12)) * 100).toFixed(2))
    ),
    fillGainPct: measured.audio.fillRms.map((entry) =>
      Number((((entry.withFill - entry.control) / Math.max(entry.control, 1e-12)) * 100).toFixed(2))
    ),
    buildGainPct: measured.audio.buildRms.map((entry) =>
      Number((((entry.last - entry.first) / Math.max(entry.first, 1e-12)) * 100).toFixed(2))
    ),
    songLraLu: Number(measured.audio.songLraLu.toFixed(2)),
    loopLraLu: Number(measured.audio.loopLraLu.toFixed(2)),
  };
  if (asJson) {
    console.log(JSON.stringify(summary, null, 2));
  } else {
    console.log(`✅ Arrangement audio (${genreId}, club form): ${summary.bars} bars rendered`);
    console.log(`   onsets per bar   : ${summary.onsetsPerBar}`);
    console.log(
      `   fx rack latency  : first sound at ${measured.audio.latency.withoutRackMs} ms bypassed vs ` +
        `${measured.audio.latency.withRackMs} ms with the rack (${measured.audio.latency.sampleRate} Hz)`
    );
    {
      const k = measured.audio.kickPhase;
      const ok = k.verdict !== "inconclusive";
      console.log(
        `   ${k.verdict === "cancellation" ? "❌" : k.verdict === "reinforcement" ? "✅" : "⚠️"} kick stacking : ` +
          `${k.band30to45.a.toExponential(3)} (${k.presetA.split(" ")[0]}) · ${k.band30to45.b.toExponential(3)} (${k.presetB.split(" ")[0]}) · ` +
          `${k.band30to45.ab.toExponential(3)} stacked = ${k.ratioToLouderDb >= 0 ? "+" : ""}${k.ratioToLouderDb} dB vs the louder single, ` +
          `38 Hz ${k.notch38Db >= 0 ? "+" : ""}${k.notch38Db} dB → ${k.verdict}`
      );
      if (!ok) console.log("   (inconclusive: the two singles differ enough in level that this window cannot separate phase from gain)");
    }
    {
      const r = measured.audio.renderSplit ?? { error: "not collected" };
      console.log(
        r.error
          ? `   ⚠️ render split   : could not measure (${r.error})`
          : `   render split     : full ${r.fullSeconds}s ${JSON.stringify(r.fullSamples)} · bypassFxRack ${r.withoutRackSeconds}s ${JSON.stringify(r.withoutRackSamples)} (rack ${r.rackSeconds}s) · master knobs off ${r.withoutMasterKnobsSeconds}s ${JSON.stringify(r.withoutMasterKnobsSamples)} (${r.masterKnobsSeconds}s)`
      );
      if (!r.error) {
        console.log("                      medians of three, with all three samples beside them: a single reading of a ninety-second render disagreed with itself by a factor of seven");
        console.log("                      `masterless` disables loudness trim, makeup and bus comp — NOT the limiter, so that figure is labelled for the three knobs it actually turns off");
      }
    }
    {
      const p = measured.audio.renderProfile ?? { error: "not collected" };
      console.log(
        p.error
          ? `   ⚠️ render profile : could not measure (${p.error})`
          : `   render profile   : ${p.seconds}s at 44.1kHz — **empty context ${p.emptyRenderSeconds}s** (the floor the browser charges), flatten ${p.flattenSeconds}s (${p.flattenBars} bars / ${p.flattenSteps} steps)`
      );
      if (!p.error) console.log("                      the full render's cost beyond these is the remainder; attributing it to a guess is what this probe refuses to do");
    }
    {
      const l = measured.audio.audioLaneLatency ?? { error: "not collected" };
      console.log(
        l.error
          ? `   ⚠️ audio lane path : could not measure (${l.error})`
          : `   audio lane path  : scheduled at ${l.expectedSeconds}s, first sound at frame ${l.firstNonZeroFrame} → **${l.latencyMs} ms** of its own latency (${l.scheduled} sample(s) scheduled, ${l.problems} problem(s))`
      );
    }
    {
      const c = measured.audio.chunking ?? { error: "not collected" };
      console.log(
        c.error
          ? `   ⚠️ chunked vs whole : could not measure (${c.error})`
          : c.skipped
            ? `   ⚠️ chunked vs whole : ${c.skipped}`
            : `   chunked vs whole : ${c.sections} sections · length ${c.lengthRatio}x · max |Δ| ${c.maxAbsDiff} · mean |Δ| ${c.meanAbsDiff} (${c.compared} samples)\n` +
              `   lean chunks      : tail ${c.tailFrames} frames trimmed · length ${c.leanLengthRatio}x · max |Δ| ${c.leanMaxAbsDiff} · mean |Δ| ${c.leanMeanAbsDiff} (${c.leanCompared} samples)` +
              `\n   overlap chunks   : length ${c.overlapLengthRatio}x · max |Δ| ${c.overlapMaxAbsDiff} · mean |Δ| ${c.overlapMeanAbsDiff} (${c.overlapCompared} samples)` +
              (c.segments ? `\n   where the diff is: head max ${c.segments.head.max} mean ${c.segments.head.mean} · mid max ${c.segments.middle.max} mean ${c.segments.middle.mean} · tail max ${c.segments.tail.max} mean ${c.segments.tail.mean}` : "")
      );
    }
    {
      const fade = measured.audio.boundaryFade;
      console.log(
        `   boundary click   : worst step within ±10 ms of the jump ${fade.clickWithout.toExponential(2)} → ${fade.clickWith.toExponential(2)}` +
          ` · no-jump control ${fade.clickSmoothWithout.toExponential(2)} → ${fade.clickSmoothWith.toExponential(2)}`
      );
      console.log(
        `   boundary fade    : discontinuities ${fade.without} → ${fade.with} with an 8 ms fade` +
          (fade.smoothWith === undefined ? "" : ` · control (no jumps) ${fade.smoothWithout} → ${fade.smoothWith}`)
      );
    }
    if (measured.audio.textureDelta) {
      console.log(
        `   texture lane A/B : top-end proxy ${measured.audio.textureDelta.perBar
          .map((value, bar) => `bar ${bar} ${value >= 0 ? "+" : ""}${value.toFixed(1)}%`)
          .join(", ")}`
      );
    }
    if (measured.audio.riserBars.length > 0) {
      const mean = (values) => (values.length ? values.reduce((a, b) => a + b, 0) / values.length : 0);
      const relative = mean(measured.audio.otherHigh) > 0
        ? (mean(measured.audio.riserHigh) / mean(measured.audio.otherHigh) - 1) * 100
        : 0;
      console.log(
        `   riser bars ${measured.audio.riserBars.join(", ")}: top-end proxy ${relative >= 0 ? "+" : ""}${relative.toFixed(1)}% ` +
          `against the other bars (one high band; the plan's three-band split is still to come)`
      );
    }
    console.log(`   mean velocity/bar: ${summary.meanVelocityPerBar}`);
    console.log(
      `   fill bars ${summary.fillBars}: high band ${summary.fillHighGainPct.map((p) => `${p >= 0 ? "+" : ""}${p}%`).join(", ")} ` +
        `(level ${summary.fillGainPct.map((p) => `${p >= 0 ? "+" : ""}${p}%`).join(", ")})`
    );
    console.log(
      `   build bars: ${summary.buildGainPct.map((p) => `${p >= 0 ? "+" : ""}${p}%`).join(", ")} rendered level for a ` +
        `ramp (${summary.patternVelocityPerBar} velocity)`
    );
    console.log(
      `   loudness range: the arrangement moves ${summary.songLraLu} LU against the loop's ${summary.loopLraLu} LU ` +
        `(a loop is repetitive by construction — the sample runs 0.3–5.9 LU)`
    );
    if (Math.abs(summary.buildGainPct[0]) < 2) {
      console.log(
        "   ⚠️ the ramp does not survive the master chain as level — the same gain recovery `duckErasedInMaster`\n" +
          "      records for the sidechain. That is P2.3's item, measured here rather than assumed."
      );
    }
  }
} finally {
  await browser.close().catch(() => {});
  server.kill("SIGTERM");
}
process.exit(0);
