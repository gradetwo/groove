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
import { LOUDNESS_FRESHNESS_TOLERANCE_DB, loudnessDrift, sampleGenreIds, freshnessToleranceFor } from "../src/utils/loudnessFreshness.ts";
const argv = process.argv.slice(2);
const argValue = (flag, fallback) => {
  const inline = argv.find((a) => a.startsWith(`${flag}=`));
  if (inline) return inline.slice(flag.length + 1);
  const i = argv.indexOf(flag);
  return i !== -1 && argv[i + 1] ? argv[i + 1] : fallback;
};
const limit = Number(argValue("--limit", "0")) || 0;
const sampleCount = Math.max(0, Number(argValue("--sample", "0")) || 0);
const reportPath = path.resolve(ROOT, argValue("--report", "scripts/loudness.baseline.json"));
const genreFilter = (argValue("--genres", "") || "") .split(",")
  .map((s) => s.trim())
  .filter(Boolean);
const bars = Math.max(1, Number(argValue("--bars", "3")) || 3);
const repeats = Math.max(1, Number(argValue("--repeats", "2")) || 2);
const port = Number(argValue("--port", process.env.PORT || "3150")) || 3150;
const forceFallback = argValue("--force-fallback", "") !== "";
const allowMixedLimiter = argValue("--allow-mixed-limiter", "") !== "";
const allowVoiceFallback = argValue("--allow-voice-fallback", "") !== "";
const reloadEveryArg = Number(argValue("--reload-every", "12"));
const reloadEvery = Number.isFinite(reloadEveryArg) && reloadEveryArg >= 0 ? Math.floor(reloadEveryArg) : 12;
const SENTINEL_GENRE_ID = "alternative-rock";
const SENTINEL_TOLERANCE_DB = 0.3;
const targetArg = argValue("--target", "");
const explicitTargetLufs = targetArg === "" ? null : Number(targetArg);
const CATEGORY_TARGET_LUFS = { "Rock/Metal": -10, "Hip Hop": -12.5, Electronic: -13, "Pop/R&B": -13.5, "Latin/World": -13.5, "Jazz/Blues": -14.5 };
const DEFAULT_CATEGORY_TARGET_LUFS = -13.5;
const makeupArg = argValue("--makeup", "default");
const masterMakeupDb = makeupArg === "default" ? undefined : Number(makeupArg);
const CEILING_DBTP = -1.0;
const metricKey = argValue("--metric", "lufs");
if (!["lufs", "rms"].includes(metricKey)) {
  console.error(`❌ --metric must be "lufs" or "rms" (got "${metricKey}")`);
  process.exit(1);
}
const METRIC = {
  lufs: { label: "LUFS (ITU-R BS.1770-4 gated integrated loudness)", legacy: "legacyLufs", before: "arrangedLufs", after: "trimmedLufs" },
  rms: { label: "unweighted broadband RMS (dBFS, whole render)", legacy: "legacyRmsDb", before: "arrangedRmsDb", after: "trimmedRmsDb" },
}[metricKey];
const isSubsetRun = limit > 0 || genreFilter.length > 0;
const outPath = path.resolve(ROOT, argValue("--out", isSubsetRun ? "scripts/loudness.partial.json" : "scripts/loudness.baseline.json"));
fs.mkdirSync(path.dirname(outPath), { recursive: true });
const TRIM_MIN_DB = -9;
const TRIM_MAX_DB = 9;
const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
function percentile(sorted, p) {
  if (sorted.length === 0) return NaN;
  if (sorted.length === 1) return sorted[0];
  const rank = (p / 100) * (sorted.length - 1);
  const lower = Math.floor(rank);
  const upper = Math.ceil(rank);
  if (lower === upper) return sorted[lower];
  return sorted[lower] + (sorted[upper] - sorted[lower]) * (rank - lower);
}
function spreadOf(entries, key) {
  const values = entries
    .map((e) => ({ id: e.id, value: e[key] }))
    .filter((e) => Number.isFinite(e.value));
  values.sort((a, b) => a.value - b.value);
  const sorted = values.map((v) => v.value);
  const min = values[0];
  const max = values[values.length - 1];
  const p10 = percentile(sorted, 10);
  const p90 = percentile(sorted, 90);
  return {
    count: values.length,
    min: min?.value ?? null,
    minGenre: min?.id ?? null,
    max: max?.value ?? null,
    maxGenre: max?.id ?? null,
    p10,
    p90,
    p90p10: p90 - p10,
    fullRange: (max?.value ?? 0) - (min?.value ?? 0),
  };
}
function assertNoVoiceFallback(ids, context) {
  if (allowVoiceFallback) return;
  const offenders = ids
    .map((id) => [id, observedVoiceFailures.get(id) ?? 0])
    .filter(([, count]) => count > 0);
  if (offenders.length === 0) return;
  console.error(`\n❌ ${offenders.length} of ${ids.length} genre(s) lost a GS-1 voice (${context}):`);
  for (const [id, count] of offenders.slice(0, 8)) console.error(`   ${id}: ${count} host(s) failed`);
  if (offenders.length > 8) console.error(`   (+${offenders.length - 8} more)`);
  console.error(
    "   The chords/lead track was voiced by the built-in synth instead, which moves the level by up\n" +
      "   to 13 dB — the row does not describe the genre. The page's WASM budget is finite and not\n" +
      "   reclaimable (~124 GS-1 hosts), so re-run (the device recycles the page), or pass\n" +
      "   --allow-voice-fallback to inspect the degraded run (never to land a baseline)."
  );
  process.exit(1);
}
function assertSingleLimiterPath(ids, context) {
  if (forceFallback || allowMixedLimiter) return;
  const offenders = ids
    .map((id) => {
      const seen = observedLimiterKinds.get(id);
      return [id, seen ? [...seen].join("+") : "unrendered"];
    })
    .filter(([, kind]) => kind !== "worklet");
  if (offenders.length === 0) return;
  console.error(`\n❌ ${offenders.length} of ${ids.length} genre(s) did not render through the worklet limiter (${context}):`);
  for (const [id, kind] of offenders) console.error(`   ${id}: ${kind}`);
  console.error(
    "   The compressor fallback is a different renderer (2.36 dB louder overall, G.14), so these\n" +
      "   numbers cannot be published alongside worklet rows. Re-run; if it persists, pass\n" +
      "   --allow-mixed-limiter to inspect it (never to land a baseline), or --force-fallback to\n" +
      "   measure the degraded path on its own."
  );
  process.exit(1);
}
const observedLimiterKinds = new Map();
const observedVoiceFailures = new Map();
let measurementsSinceReload = 0;
async function measureGenre(page, genreId, trimDb, { discard = false } = {}) {
  measurementsSinceReload += 1;
  const measured = await page.evaluate(
    async ({ genreId: id, trimDb: trim, bars: barsArg, repeats: repeatsArg, makeupDb }) => {
      const [wav, genresModule, mixModule, loudness, trackUtils] = await Promise.all([
        import("/src/audio/WavExporter.ts"),
        import("/src/data/genres/index.ts"),
        import("/src/data/genreMix.ts"),
        import("/src/test/helpers/loudness.ts"),
        import("/src/utils/trackUtils.ts"),
      ]);
      const genre = genresModule.ALL_GENRES.find((g) => g.id === id);
      if (!genre) throw new Error(`unknown genre id: ${id}`);
      const drumKit = trackUtils.getDefaultDrumKitForGenre(genre);
      const runs = [];
      const limiterKinds = new Set();
      let gs1HostFailures = 0;
      const render = async (pattern) => {
        const buffer = await wav.renderPatternOffline(pattern, {
          bars: barsArg,
          drumKit,
          loudnessTrimDb: trim === null ? 0 : trim,
          masterMakeupDb: makeupDb,
          onLimiterKind: (kind) => limiterKinds.add(kind),
          onGs1HostFailures: (count) => {
            gs1HostFailures = Math.max(gs1HostFailures, count);
          },
        });
        const channels = [];
        for (let c = 0; c < buffer.numberOfChannels; c++) channels.push(buffer.getChannelData(c));
        const result = loudness.measureLoudness(channels, buffer.sampleRate);
        return {
          integratedLufs: result.integratedLufs,
          samplePeakDb: result.samplePeakDb,
          truePeakDb: result.truePeakDb,
          rmsDb: loudness.sampleRmsDb(channels),
          gatedBlockCount: result.gatedBlockCount,
          durationSec: buffer.duration,
        };
      };
      for (let r = 0; r < repeatsArg; r++) {
        let measured = null;
        for (let attempt = 0; attempt < 3; attempt += 1) {
          measured = await render(mixModule.applyGenreMixDefaults(genre.sequencer_pattern, genre.id));
          if (Number.isFinite(measured.integratedLufs)) break;
          console.log(`  retrying ${genre.id}: attempt ${attempt + 1} measured ${measured.integratedLufs}`);
        }
        runs.push(measured);
      }
      const median = (key) => {
        const sorted = runs.map((run) => run[key]).sort((a, b) => a - b);
        return sorted[Math.floor(sorted.length / 2)];
      };
      const spread = Math.max(...runs.map((r) => r.integratedLufs)) -
        Math.min(...runs.map((r) => r.integratedLufs));
      return {
        arrangedLufs: median("integratedLufs"),
        arrangedPeakDb: median("samplePeakDb"),
        arrangedTruePeakDb: median("truePeakDb"),
        arrangedRmsDb: median("rmsDb"),
        gatedBlockCount: runs[0].gatedBlockCount,
        limiterKind: [...limiterKinds].join("+") || "unknown",
        gs1HostFailures,
        withinGenreSpreadDb: spread,
        durationSec: runs[0].durationSec,
        sampleRate: 44100,
      };
    },
    { genreId, trimDb, bars, repeats, makeupDb: masterMakeupDb }
  );
  if (!discard) {
    observedVoiceFailures.set(genreId, Math.max(observedVoiceFailures.get(genreId) ?? 0, measured?.gs1HostFailures ?? 0));
  }
  const seen = observedLimiterKinds.get(genreId) ?? new Set();
  if (!discard) {
    for (const kind of String(measured?.limiterKind ?? "").split("+")) {
      if (kind && kind !== "unknown") seen.add(kind);
    }
    observedLimiterKinds.set(genreId, seen);
  }
  return measured;
}
async function measureLegacy(page, genreId) {
  measurementsSinceReload += 1;
  return page.evaluate(
    async ({ genreId: id, bars: barsArg }) => {
      const [wav, genresModule, loudness, trackUtils] = await Promise.all([import("/src/audio/WavExporter.ts"), import("/src/data/genres/index.ts"), import("/src/test/helpers/loudness.ts"), import("/src/utils/trackUtils.ts")]);
      const genre = genresModule.ALL_GENRES.find((g) => g.id === id);
      const buffer = await wav.renderPatternOffline(genre.sequencer_pattern, { bars: barsArg, drumKit: trackUtils.getDefaultDrumKitForGenre(genre), loudnessTrimDb: 0 });
      const channels = [];
      for (let c = 0; c < buffer.numberOfChannels; c++) channels.push(buffer.getChannelData(c));
      const result = loudness.measureLoudness(channels, buffer.sampleRate);
      return { legacyLufs: result.integratedLufs, legacyPeakDb: result.samplePeakDb, legacyTruePeakDb: result.truePeakDb, legacyRmsDb: loudness.sampleRmsDb(channels) };
    },
    { genreId, bars }
  );
}
async function probeLimiterKind(page) {
  return page.evaluate(async () => {
    const [{ buildMasterGraph }, limiterModule] = await Promise.all([import("/src/audio/masterGraph.ts"), import("/src/audio/MasterLimiter.ts")]);
    const ctx = new OfflineAudioContext(2, 4096, 44100);
    const graph = buildMasterGraph(ctx, { loudnessTrimDb: 0 });
    try {
      const kind = await graph.limiter.ready;
      return {
        kind,
        contractCeilingDb: limiterModule.MASTER_LIMITER_CEILING_DB,
        internalCeilingDb: limiterModule.MASTER_LIMITER_INTERNAL_CEILING_DB,
        latencySeconds: graph.limiter.latencySeconds ?? null,
        hasWorkletApi: typeof ctx.audioWorklet?.addModule === "function",
      };
    } finally {
      try {
        graph.destroy();
      } catch {
        /* best effort */
      }
    }
  });
}
async function listGenreIds(page) {
  return page.evaluate(async () => {
    const { ALL_GENRES } = await import("/src/data/genres/index.ts");
    return ALL_GENRES.map((g) => ({ id: g.id, category: g.category }));
  });
}
function startDevServer() {
  return new Promise((resolve, reject) => {
    const viteBin = path.join(ROOT, "node_modules/vite/bin/vite.js");
    const child = spawn(process.execPath, [viteBin, "--port", String(port), "--strictPort"], { cwd: ROOT, env: { ...process.env, PORT: String(port) }, stdio: ["ignore", "pipe", "pipe"] });
    let output = "";
    const onData = (chunk) => {
      output += chunk.toString();
      if (/Local:\s+http/.test(output) || /ready in/.test(output)) resolve(child);
    };
    child.stdout.on("data", onData);
    child.stderr.on("data", (chunk) => {
      output += chunk.toString();
    });
    child.on("error", reject);
    child.on("exit", (code) => reject(new Error(`vite exited early (${code}):\n${output}`)));
    setTimeout(() => reject(new Error(`vite did not become ready in 60s:\n${output}`)), 60000);
  });
}
async function waitForServer(url) {
  for (let attempt = 0; attempt < 120; attempt++) {
    try {
      const res = await fetch(url, { method: "GET" });
      if (res.ok) return;
    } catch {
      /* not up yet */
    }
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error(`dev server never answered at ${url}`);
}
(async () => {
  const baseUrl = `http://127.0.0.1:${port}`;
  console.log("===============================================================");
  console.log("  🔊 GROOVE LAB genre loudness baseline (BS.1770 LUFS, offline render)");
  console.log(`  target: ${baseUrl}   bars=${bars}   repeats=${repeats}${limit ? `   limit=${limit}` : ""}`);
  console.log("===============================================================\n");
  const server = await startDevServer();
  process.on("exit", () => {
    try {
      server.kill("SIGTERM");
    } catch {
      /* already gone */
    }
  });
  const browser = await chromium.launch({ args: ["--no-sandbox"] });
  const results = [];
  const failures = [];
  try {
    await waitForServer(baseUrl);
    const context = await browser.newContext();
    const page = await context.newPage();
    page.on("console", (msg) => {
      if (msg.type() === "error") process.stderr.write(`  [page error] ${msg.text()}\n`);
      // The limiter's install failure is a `console.warn`, and a silent fallback is exactly how a
      // render can come out above the true-peak ceiling without anything saying so. Forward it.
      else if (/MasterLimiter/.test(msg.text())) process.stderr.write(`  [limiter] ${msg.text()}\n`);
    });
    await page.route("**/__loudness_probe__.html", (route) =>
      route.fulfill({ contentType: "text/html", body: "<!doctype html><html><head><meta charset=\"utf-8\"><title>groove loudness probe</title></head><body></body></html>" })
    );
    if (forceFallback) {
      await page.addInitScript(() => {
        if (typeof AudioWorklet === "undefined") return;
        AudioWorklet.prototype.addModule = function forcedFallback() {
          return Promise.reject(new DOMException("forced fallback (measurement mode)", "NotSupportedError"));
        };
      });
      console.log("Forcing the compressor fallback (addModule always rejects) — not a baseline run.");
    }
    await page.goto(`${baseUrl}/__loudness_probe__.html`, { waitUntil: "domcontentloaded", timeout: 60000 });
    let catalog = await listGenreIds(page);
    if (genreFilter.length > 0) {
      const wanted = new Set(genreFilter);
      const unknown = genreFilter.filter((id) => !catalog.some((c) => c.id === id));
      if (unknown.length) throw new Error(`unknown --genres id(s): ${unknown.join(", ")}`);
      catalog = genreFilter.map((id) => catalog.find((c) => c.id === id));
    } else if (limit > 0) {
      catalog = catalog.slice(0, limit);
    }
    console.log(`Measuring ${catalog.length} genre(s)...`);
    if (sampleCount === 0) {
      console.log(`[start] ${catalog.length} genres → ${path.relative(ROOT, outPath)} (progress: ${path.relative(ROOT, outPath)}.progress.json) at ${new Date().toISOString()}`);
    }
    let limiterProbe = null;
    try {
      limiterProbe = await probeLimiterKind(page);
      console.log(
        `Limiter path: ${limiterProbe.kind} (contract ${limiterProbe.contractCeilingDb} dBTP, ` +
          `detector targets ${limiterProbe.internalCeilingDb} dBTP, lookahead ${limiterProbe.latencySeconds}s, ` +
          `AudioWorklet API ${limiterProbe.hasWorkletApi ? "available" : "missing"})`
      );
    } catch (error) {
      console.log(`Limiter probe failed: ${error.message}`);
    }
    try {
      const warmupStartedAt = Date.now();
      await measureGenre(page, catalog[0].id, null, { discard: true });
      console.log(`Warm-up render (discarded): ${catalog[0].id} (${Date.now() - warmupStartedAt} ms)`);
    } catch (error) {
      console.log(`Warm-up render failed (continuing): ${error.message}`);
    }
    const sentinelId = catalog.some((c) => c.id === SENTINEL_GENRE_ID) ? SENTINEL_GENRE_ID : catalog[0].id;
    let sentinelLufs = null;
    const checkSentinel = async (context) => {
      const sentinel = await measureGenre(page, sentinelId, null);
      if (!Number.isFinite(sentinel?.arrangedLufs)) return;
      if (sentinelLufs === null) {
        sentinelLufs = sentinel.arrangedLufs;
        console.log(`  sentinel ${sentinelId}: ${sentinelLufs.toFixed(3)} LUFS (${context})`);
        return;
      }
      const drift = sentinel.arrangedLufs - sentinelLufs;
      console.log(
        `  sentinel ${sentinelId}: ${sentinel.arrangedLufs.toFixed(3)} LUFS ` +
          `(Δ ${drift >= 0 ? "+" : ""}${drift.toFixed(3)} dB, ${context})`
      );
      if (Math.abs(drift) > SENTINEL_TOLERANCE_DB) {
        console.error(
          `\n❌ the measuring page degraded: sentinel ${sentinelId} measured ${sentinelLufs.toFixed(3)} LUFS ` +
            `and now measures ${sentinel.arrangedLufs.toFixed(3)} (Δ ${drift >= 0 ? "+" : ""}${drift.toFixed(3)} dB) ${context}.\n` +
            "   A page that has rendered too many genres renders the same genre differently, so no row\n" +
            "   from this run can be published. Nothing was written."
        );
        process.exit(1);
      }
    };
    const recyclePage = async (label) => {
      await page.reload({ waitUntil: "domcontentloaded", timeout: 60000 });
      measurementsSinceReload = 0;
      await measureGenre(page, catalog[0].id, null, { discard: true });
      measurementsSinceReload = 0;
      console.log(`  recycled the measuring page ${label}`);
    };
    const recyclePageIfDue = async () => {
      if (reloadEvery <= 0 || measurementsSinceReload < reloadEvery) return;
      await recyclePage(`after ${reloadEvery} measurement(s)`);
      await checkSentinel("after page reload");
    };
    if (sampleCount > 0) {
      const ids = sampleGenreIds(
        catalog.map((c) => c.id),
        sampleCount
      );
      if (!fs.existsSync(reportPath)) {
        throw new Error(`--sample needs a readable report: ${path.relative(ROOT, reportPath)}`);
      }
      const baseline = JSON.parse(fs.readFileSync(reportPath, "utf8"));
      if (!baseline?.genres) {
        throw new Error(`--sample needs a report with a genre table: ${path.relative(ROOT, reportPath)}`);
      }
      console.log(
        `Re-rendering ${ids.length} genre(s) to check the report still describes the code ` +
          `(tolerance ±${LOUDNESS_FRESHNESS_TOLERANCE_DB} dB)...`
      );
      const measuredNow = [];
      for (const [index, id] of ids.entries()) {
        const startedAt = Date.now();
        const arranged = await measureGenre(page, id, null);
        const expected = baseline.genres[id]?.arrangedLufs;
        measuredNow.push({ genreId: id, arrangedLufs: arranged.arrangedLufs });
        const delta = typeof expected === "number" ? arranged.arrangedLufs - expected : Number.NaN;
        console.log(
          `  [${String(index + 1).padStart(3)}/${ids.length}] ${id.padEnd(24)}` +
            ` report ${typeof expected === "number" ? expected.toFixed(2) : "—"} LUFS` +
            `   now ${arranged.arrangedLufs.toFixed(2)} LUFS` +
            `   Δ ${Number.isFinite(delta) ? (delta >= 0 ? "+" : "") + delta.toFixed(2) : "n/a"}` +
            `  (${Date.now() - startedAt} ms)`
        );
      }
      assertSingleLimiterPath(ids, "sample check");
      assertNoVoiceFallback(ids, "sample check");
      const drift = loudnessDrift(measuredNow, baseline.genres, freshnessToleranceFor);
      console.log("===============================================================");
      if (drift.length === 0) {
        console.log(
          `✅ The loudness report still describes the code (${ids.length} genre(s) re-rendered, ` +
            `all within ±${LOUDNESS_FRESHNESS_TOLERANCE_DB} dB).`
        );
      } else {
        console.error(`❌ ${drift.length} of ${ids.length} sampled genre(s) no longer match the report:`);
        for (const row of drift) {
          console.error(
            `   ${row.genreId}: report ${Number.isFinite(row.expected) ? row.expected.toFixed(2) : "missing"}` +
              ` LUFS, now ${row.actual.toFixed(2)} LUFS (Δ ${Number.isFinite(row.delta) ? row.delta.toFixed(2) : "n/a"} dB)`
          );
        }
        console.error(
          "\n   Re-record with `node scripts/measure_genre_loudness.mjs` and update src/data/genreMix.ts" +
            " (`node scripts/apply_loudness_trims.mjs`) before landing."
        );
        process.exitCode = 1;
      }
      console.log("===============================================================");
      return;
    }
    await recyclePage("once before the reference, so it is measured on a warm page like every later check");
    await checkSentinel("reference (warm page)");
    const measured = [];
    for (const [index, entry] of catalog.entries()) {
      const startedAt = Date.now();
      try {
        await recyclePageIfDue();
        const legacy = await measureLegacy(page, entry.id);
        const arranged = await measureGenre(page, entry.id, null);
        measured.push({ ...entry, ...legacy, ...arranged, trimDb: 0 });
        if (measured.length % 5 === 0) {
          fs.writeFileSync(`${outPath}.progress.json`, `${JSON.stringify({ generatedBy: "measure_genre_loudness.mjs", partial: true, done: measured.length, total: catalog.length, genres: measured }, null, 0)}\n`);
        }
        assertSingleLimiterPath([entry.id], "pass 1");
        assertNoVoiceFallback([entry.id], "pass 1");
        process.stdout.write(
          `  [${String(index + 1).padStart(3)}/${catalog.length}] ${entry.id.padEnd(24)}` +
            ` legacy ${legacy.legacyLufs.toFixed(2)} LUFS   arranged ${arranged.arrangedLufs.toFixed(2)} LUFS` +
            `   ±${arranged.withinGenreSpreadDb.toFixed(2)} dB  (${Date.now() - startedAt} ms)\n`
        );
      } catch (error) {
        failures.push({ genreId: entry.id, pass: "unity", error: String(error.message || error) });
        process.stdout.write(`  [${String(index + 1).padStart(3)}/${catalog.length}] ${entry.id} FAILED: ${error.message}\n`);
      }
    }
    if (measured.length === 0) throw new Error("no genre could be measured");
    const arrangedSorted = measured.map((m) => m[METRIC.before]).sort((a, b) => a - b);
    const libraryMedianLufs = percentile(arrangedSorted, 50);
    const LIMITER_CEILING_DBTP = -1.3;
    const achievableCeilingLufs = (entry, lufs, truePeak) => {
      const crest = Number.isFinite(truePeak) && Number.isFinite(lufs) ? truePeak - lufs : null;
      if (crest === null || crest <= 0) return null;
      return LIMITER_CEILING_DBTP - crest;
    };
    const categoryTargetOf = (entry) =>
      explicitTargetLufs !== null && Number.isFinite(explicitTargetLufs)
        ? explicitTargetLufs
        : CATEGORY_TARGET_LUFS[entry.category] ?? DEFAULT_CATEGORY_TARGET_LUFS;
    for (const entry of measured) {
      const ceiling = achievableCeilingLufs(entry, entry[METRIC.before], entry.arrangedTruePeakDb);
      const wanted = categoryTargetOf(entry);
      entry.categoryTargetLufs = Number(wanted.toFixed(2));
      entry.achievableLufs = ceiling === null ? null : Number(ceiling.toFixed(2));
      entry.targetLufs = Number((ceiling === null ? wanted : Math.min(wanted, ceiling)).toFixed(3));
      entry.crestDb = Number.isFinite(entry.arrangedTruePeakDb)
        ? Number((entry.arrangedTruePeakDb - entry[METRIC.before]).toFixed(3))
        : null;
      if (entry.achievableLufs !== null && entry.achievableLufs < wanted - 0.05) {
        entry.targetCappedByDynamics = true;
      }
    }
    const targetLufs = libraryMedianLufs;
    const targetFor = (entry) => entry.targetLufs;
    const clampHits = { min: 0, max: 0, total: 0 };
    const noteClamp = (raw) => {
      if (raw < TRIM_MIN_DB) clampHits.min++;
      if (raw > TRIM_MAX_DB) clampHits.max++;
      if (raw < TRIM_MIN_DB || raw > TRIM_MAX_DB) clampHits.total++;
    };
    for (const entry of measured) {
      const raw = targetFor(entry) - entry[METRIC.before];
      noteClamp(raw);
      entry.trimDb = Number(clamp(raw, TRIM_MIN_DB, TRIM_MAX_DB).toFixed(2));
      entry.trimIterations = 0;
    }
    const capped = measured.filter((e) => e.targetCappedByDynamics);
    console.log(
      `\nTargets: ${explicitTargetLufs !== null ? `explicit ${targetLufs.toFixed(2)} LUFS` : "per category"}` +
        `   [library median ${libraryMedianLufs.toFixed(2)}]`
    );
    if (explicitTargetLufs === null) {
      for (const [cat, lufs] of Object.entries(CATEGORY_TARGET_LUFS)) {
        const n = measured.filter((e) => e.category === cat).length;
        console.log(`  ${cat.padEnd(14)} target ${String(lufs).padStart(6)} LUFS   (${n} genre(s))`);
      }
    }
    if (capped.length > 0) {
      console.log(
        `  ${capped.length}/${measured.length} genre(s) capped by their own dynamics: their ` +
          `peak-to-loudness ratio is too wide for their category target at a ` +
          `${LIMITER_CEILING_DBTP} dBTP ceiling, so they stop at the loudest level it allows.`
      );
    }
    const MAX_TRIM_ROUNDS = 5;
    const TRIM_TOLERANCE_DB = 0.2;
    const clampLimited = [];
    const stillOutside = [];
    let queue = measured.slice();
    let roundsRun = 0;
    for (let round = 1; round <= MAX_TRIM_ROUNDS; round++) {
      roundsRun = round;
      console.log(`\nTrim round ${round}: rendering ${queue.length} genre(s)...`);
      for (const [index, entry] of queue.entries()) {
        try {
          await recyclePageIfDue();
          const trimmed = await measureGenre(page, entry.id, entry.trimDb);
          entry.trimmedLufs = trimmed.arrangedLufs;
          entry.trimmedPeakDb = trimmed.arrangedPeakDb;
          entry.trimmedTruePeakDb = trimmed.arrangedTruePeakDb;
          entry.trimmedRmsDb = trimmed.arrangedRmsDb;
          entry.trimIterations = round;
          assertSingleLimiterPath([entry.id], `trim round ${round}`);
          assertNoVoiceFallback([entry.id], `trim round ${round}`);
        } catch (error) {
          failures.push({ genreId: entry.id, pass: `trim-round-${round}`, error: String(error.message || error) });
        }
        if ((index + 1) % 10 === 0 || index === queue.length - 1) {
          process.stdout.write(`  round ${round}: ${index + 1}/${queue.length}\n`);
        }
      }
      const next = [];
      for (const entry of measured) {
        const residual = targetFor(entry) - entry.trimmedLufs;
        if (!Number.isFinite(residual) || Math.abs(residual) <= TRIM_TOLERANCE_DB) continue;
        const candidate = clamp(entry.trimDb + residual, TRIM_MIN_DB, TRIM_MAX_DB);
        if (candidate === entry.trimDb) {
          clampLimited.push({ id: entry.id, trimDb: entry.trimDb, residualDb: Number(residual.toFixed(3)) });
          continue;
        }
        next.push({ entry, trim: Number(candidate.toFixed(2)) });
      }
      if (next.length === 0) {
        console.log(`  converged after round ${round}`);
        break;
      }
      console.log(`  ${next.length} genre(s) still outside ±${TRIM_TOLERANCE_DB} dB`);
      for (const { entry, trim } of next) entry.trimDb = trim;
      queue = next.map((n) => n.entry);
    }
    for (const entry of measured) {
      const residual = targetFor(entry) - entry.trimmedLufs;
      if (Number.isFinite(residual) && Math.abs(residual) > TRIM_TOLERANCE_DB) {
        stillOutside.push({ id: entry.id, residualDb: Number(residual.toFixed(3)), trimDb: entry.trimDb, trimIterations: entry.trimIterations ?? 0 });
      }
    }
    if (stillOutside.length > 0) {
      console.log(
        `\n  informational: ${stillOutside.length} genre(s) finished outside ±${TRIM_TOLERANCE_DB} dB after ${roundsRun} round(s); ` +
          `worst ${stillOutside .slice()
            .sort((a, b) => Math.abs(b.residualDb) - Math.abs(a.residualDb))[0]
            .residualDb.toFixed(2)} dB`
      );
    }
    const spreadPass = (legacyKey, beforeKey, afterKey) => ({ legacyBefore: spreadOf(measured, legacyKey), arrangedBefore: spreadOf(measured, beforeKey), after: spreadOf(measured, afterKey) });
    const spread = {
      ...spreadPass(METRIC.legacy, METRIC.before, METRIC.after),
      metric: METRIC.label,
      lufs: spreadPass("legacyLufs", "arrangedLufs", "trimmedLufs"),
      rms: spreadPass("legacyRmsDb", "arrangedRmsDb", "trimmedRmsDb"),
    };
    assertSingleLimiterPath(measured.map((entry) => entry.id), "full run");
    assertNoVoiceFallback(measured.map((entry) => entry.id), "full run");
    for (const entry of measured) {
      const seen = observedLimiterKinds.get(entry.id);
      if (seen && seen.size > 0) entry.limiterKind = [...seen].join("+");
    }
    const report = {
      generatedBy: "scripts/measure_genre_loudness.mjs",
      generatedAt: new Date().toISOString(),
      subset: isSubsetRun,
      limit: limit > 0 ? limit : null,
      genreCount: measured.length,
      bars,
      repeats,
      limiter: limiterProbe,
      trimConvergence: { rounds: roundsRun, toleranceDb: TRIM_TOLERANCE_DB, maxRounds: MAX_TRIM_ROUNDS, stillOutside, clampLimited },
      sampleRate: 44100,
      path: "offline: renderPatternOffline() via Vite dev server (no live AudioContext, post-limiter)",
      metric: {
        primary: metricKey,
        primaryLabel: METRIC.label,
        loudness:
          "ITU-R BS.1770-4 gated integrated loudness (LUFS), K-weighting designed analytically, 400 ms blocks / 75% overlap, -70 LUFS absolute + -10 LU relative gate",
        rms: "unweighted broadband RMS over the whole render, dBFS (cross-check for windowed live-path probes)",
        peak: "sample peak in dBFS (true-peak/oversampled metering is NOT implemented)",
        trimPlacement: "master trim applied pre-limiter (same relative position as the live engine)",
        note: "the gate ignores silence-between-hits, which is why sparse genres read far higher in LUFS than in windowed RMS",
      },
      targetLufs: Number(targetLufs.toFixed(3)),
      target: Number(targetLufs.toFixed(3)),
      targetSource: explicitTargetLufs !== null ? "explicit" : "per-category",
      categoryTargets: explicitTargetLufs !== null ? null : CATEGORY_TARGET_LUFS,
      cappedByDynamics: measured.filter((e) => e.targetCappedByDynamics).map((e) => e.id),
      libraryMedianLufs: Number(libraryMedianLufs.toFixed(3)),
      masterMakeupDb: masterMakeupDb === undefined ? "graph-default" : masterMakeupDb,
      targetMetric: METRIC.label,
      trimRangeDb: { min: TRIM_MIN_DB, max: TRIM_MAX_DB },
      clampHits,
      spread,
      genres: Object.fromEntries(
        measured.map((entry) => {
          if (!Number.isFinite(entry.withinGenreSpreadDb)) {
            throw new Error(
              `${entry.id}: no repeat spread was measured for this row; re-run the re-record rather than publishing it`
            );
          }
          return [
          entry.id,
          {
            category: entry.category,
            legacyLufs: Number(entry.legacyLufs.toFixed(3)),
            legacyPeakDb: Number(entry.legacyPeakDb.toFixed(3)),
            legacyRmsDb: Number(entry.legacyRmsDb.toFixed(3)),
            arrangedLufs: Number(entry.arrangedLufs.toFixed(3)),
            arrangedPeakDb: Number(entry.arrangedPeakDb.toFixed(3)),
            arrangedTruePeakDb: Number.isFinite(entry.arrangedTruePeakDb)
              ? Number(entry.arrangedTruePeakDb.toFixed(3))
              : null,
            arrangedRmsDb: Number(entry.arrangedRmsDb.toFixed(3)),
            limiterKind: entry.limiterKind ?? "unknown",
            gs1HostFailures: entry.gs1HostFailures ?? 0,
            trimDb: entry.trimDb,
            trimmedLufs: Number.isFinite(entry.trimmedLufs)
              ? Number(entry.trimmedLufs.toFixed(3))
              : Number.isFinite(entry.arrangedLufs) && entry.trimDb === 0
                ? Number(entry.arrangedLufs.toFixed(3))
                : null,
            trimmedPeakDb: Number.isFinite(entry.trimmedPeakDb)
              ? Number(entry.trimmedPeakDb.toFixed(3))
              : Number.isFinite(entry.arrangedPeakDb) && entry.trimDb === 0
                ? Number(entry.arrangedPeakDb.toFixed(3))
                : null,
            trimmedTruePeakDb: Number.isFinite(entry.trimmedTruePeakDb)
              ? Number(entry.trimmedTruePeakDb.toFixed(3))
              : Number.isFinite(entry.arrangedTruePeakDb) && entry.trimDb === 0
                ? Number(entry.arrangedTruePeakDb.toFixed(3))
                : null,
            trimmedRmsDb: Number.isFinite(entry.trimmedRmsDb)
              ? Number(entry.trimmedRmsDb.toFixed(3))
              : Number.isFinite(entry.arrangedRmsDb) && entry.trimDb === 0
                ? Number(entry.arrangedRmsDb.toFixed(3))
                : null,
            withinGenreSpreadDb: Number(entry.withinGenreSpreadDb.toFixed(3)),
            categoryTargetLufs: entry.categoryTargetLufs,
            targetLufs: entry.targetLufs,
            achievableLufs: entry.achievableLufs,
            crestDb: entry.crestDb,
            targetCappedByDynamics: Boolean(entry.targetCappedByDynamics),
            gatedBlockCount: entry.gatedBlockCount,
            trimIterations: entry.trimIterations ?? 0,
          },
        ];
        })
      ),
      unmeasured: failures,
    };
    fs.writeFileSync(outPath, `${JSON.stringify(report, null, 2)}\n`);
    console.log("\n---------------------------------------------------------------");
    console.log(`  genres measured      : ${report.genreCount}${failures.length ? ` (${failures.length} failure(s))` : ""}`);
    console.log(`  target (median LUFS) : ${report.targetLufs}`);
    const printSpread = (label, s) =>
      console.log(
        `  ${label.padEnd(26)}: p10 ${s.p10.toFixed(2)}  p90 ${s.p90.toFixed(2)}  ` +
          `p90−p10 ${s.p90p10.toFixed(2)} dB   min ${s.min.toFixed(2)} (${s.minGenre})  ` +
          `max ${s.max.toFixed(2)} (${s.maxGenre})`
      );
    console.log(`  primary metric       : ${METRIC.label}`);
    printSpread(`before/legacy [${metricKey}]`, spread.legacyBefore);
    printSpread(`before/arranged [${metricKey}]`, spread.arrangedBefore);
    printSpread(`after [${metricKey}]`, spread.after);
    const other = metricKey === "lufs" ? spread.rms : spread.lufs;
    printSpread(`after [${metricKey === "lufs" ? "rms" : "lufs"}]`, other.after);
    console.log(
      `  clamp hits           : ${clampHits.total} (min ${clampHits.min}, max ${clampHits.max})`
    );
    const truePeakRows = Object.values(report.genres).filter(
      (g) =>
        Number.isFinite(g.trimmedTruePeakDb) ||
        Number.isFinite(g.arrangedTruePeakDb) ||
        Number.isFinite(g.legacyTruePeakDb)
    );
    if (truePeakRows.length > 0) {
      const pick = (g) =>
        Number.isFinite(g.trimmedTruePeakDb)
          ? g.trimmedTruePeakDb
          : Number.isFinite(g.arrangedTruePeakDb)
            ? g.arrangedTruePeakDb
            : g.legacyTruePeakDb;
      const worst = Object.entries(report.genres)
        .map(([id, g]) => ({ id, db: pick(g) }))
        .filter((r) => Number.isFinite(r.db))
        .sort((a, b) => b.db - a.db);
      const overCeiling = worst.filter((r) => r.db > CEILING_DBTP).length;
      console.log(
        `  true peak (dBTP)     : worst ${worst[0] ? `${worst[0].db.toFixed(2)} (${worst[0].id})` : "n/a"}` +
          `   above ${CEILING_DBTP} dBTP: ${overCeiling}/${worst.length}`
      );
      if (overCeiling > 0) {
        console.log(
          `    ⚠️  ${overCeiling} genre(s) still exceed the ${CEILING_DBTP} dBTP ceiling:` +
            ` ${worst.filter((r) => r.db > CEILING_DBTP).slice(0, 5).map((r) => `${r.id} ${r.db.toFixed(2)}`).join(", ")}`
        );
      }
    }
    console.log(`  report               : ${path.relative(ROOT, outPath)}`);
    console.log("===============================================================");
  } finally {
    await browser.close();
    server.kill("SIGTERM");
  }
  if (failures.length > 0) {
    console.error(`\n⚠️  ${failures.length} measurement(s) failed — see report.unmeasured`);
  }
})();
