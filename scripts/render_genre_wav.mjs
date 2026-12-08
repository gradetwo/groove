#!/usr/bin/env node
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { spawn } from "node:child_process";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
const require = createRequire(import.meta.url);
const playwright = require("playwright");
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const arg = (name, fallback = "") => {
  const inline = process.argv.find((a) => a.startsWith(`${name}=`));
  if (inline) return inline.slice(name.length + 1);
  const at = process.argv.indexOf(name);
  return at !== -1 && process.argv[at + 1] ? process.argv[at + 1] : fallback;
};
const genre = arg("--genre");
if (!genre) {
  console.error("usage: node scripts/render_genre_wav.mjs --genre=<id> [--bars=2] [--out=path.wav] [--seamless-loop]");
  process.exit(2);
}
const bars = Math.max(1, Number(arg("--bars", "2")) || 2);
const out = path.resolve(arg("--out", `/tmp/${genre}.wav`));
const port = Number(arg("--port", "5350")) || 5350;
const seamlessLoop = process.argv.includes("--seamless-loop");
const noGs1 = process.argv.includes("--no-gs1");
const stemRole = arg("--stem", "");
const soloRole = arg("--solo", "");
const gs1Param = arg("--gs1-param", "");
const sendsOff = arg("--sends", "") === "0";
const noNoteOff = process.argv.includes("--no-note-off");
const captureEvents = process.argv.includes("--capture-events");
const noStrip = process.argv.includes("--no-strip");
const noBusComp = process.argv.includes("--no-bus-comp");
const capturesOut = arg("--captures-out", "");
const raw = process.argv.includes("--raw");
const browserName = (arg("--browser", "chromium") || "chromium").toLowerCase();
const waitForServer = (url, timeoutMs = 30000) =>
  new Promise((resolve, reject) => {
    const started = Date.now();
    const tick = () => {
      http
        .get(url, (res) => {
          res.resume();
          resolve();
        })
        .on("error", () => {
          if (Date.now() - started > timeoutMs) reject(new Error(`dev server never came up on ${url}`));
          else setTimeout(tick, 250);
        });
    };
    tick();
  });
const viteBin = path.join(ROOT, "node_modules", "vite", "bin", "vite.js");
const server = spawn(process.execPath, [viteBin, "--port", String(port), "--strictPort"], { cwd: ROOT, stdio: ["ignore", "pipe", "pipe"] });
let serverLog = "";
server.stdout.on("data", (chunk) => {
  serverLog += chunk.toString();
});
server.stderr.on("data", (chunk) => {
  serverLog += chunk.toString();
});
let exitCode = 0;
try {
  const url = `http://127.0.0.1:${port}/`;
  await waitForServer(url);
  const engine = playwright[browserName];
  if (!engine) throw new Error(`unknown browser ${browserName} (chromium | webkit | firefox)`);
  const browser = await engine.launch({ args: browserName === "chromium" ? ["--no-sandbox"] : [] });
  const page = await browser.newPage();
  await page.addInitScript(
    (flags) => {
      window.__probeFlags = flags;
    },
    {
      noNoteOff: process.argv.includes("--no-note-off"),
      captureEvents: process.argv.includes("--capture-events"),
      noGs1: process.argv.includes("--no-gs1"),
      noStrip: process.argv.includes("--no-strip"),
      noBusComp: process.argv.includes("--no-bus-comp"),
      noFxRack: process.argv.includes("--no-fx-rack"),
      directOut: process.argv.includes("--direct-out"),
      limiterCeilingDb: arg("--limiter-ceiling", ""),
      sendsOff: process.argv.includes("--sends=0"),
      reverbHpf: arg("--reverb-hpf", ""),
    }
  );
  page.on("pageerror", (error) => console.error("[page]", error.message));
  await page.goto(captureEvents ? `${url}${url.includes("?") ? "&" : "?"}capture=1` : url, { waitUntil: "domcontentloaded", timeout: 60000 });
  const result = await page.evaluate(
    async ({ genreId, bars, seamlessLoop, noGs1, stemRole, soloRole, gs1Param, sendsOff, noNoteOff, captureEvents, raw }) => {
      const pageSearch = (globalThis.location?.search) ?? "(no location)";
      const flags = globalThis.__probeFlags ?? {};
      const flagSetImmediately = (() => {
        if (flags.captureEvents) globalThis.__gs1Capture = true;
        return Boolean(globalThis.__gs1Capture);
      })();
      const [genres, wav, mix, trackStates, gs1Tracks] = await Promise.all([
        import("/src/data/genres/index.ts"),
        import("/src/audio/WavExporter.ts"),
        import("/src/data/genreMix.ts"),
        import("/src/audio/trackStates.ts"),
        import("/src/audio/gs1/gs1Tracks.ts"),
      ]);
      if (noGs1) gs1Tracks.setGs1RoutingEnabled(false);
      if (flags.noStrip) globalThis.__noStrip = true;
      if (flags.noNoteOff) globalThis.__noNoteOff = true;
      if (gs1Param) {
        const [rawId, rawValue] = String(gs1Param).split("=");
        const patches = await import("/src/data/gs1Patches.ts");
        const id = Number(rawId);
        const value = Number(rawValue);
        if (!Number.isFinite(id) || !Number.isFinite(value)) return { error: `bad --gs1-param ${gs1Param}` };
        for (const patch of Object.values(patches.GS1_PATCHES)) patch[id] = value;
      }
      const entry = genres.ALL_GENRES.find((g) => g.id === genreId);
      if (!entry) return { error: `unknown genre ${genreId}` };
      const pattern = raw ? entry.sequencer_pattern : mix.patternFromGenre(entry);
      const stemIndex = stemRole
        ? pattern.tracks.findIndex((track) => track.track_id === stemRole)
        : undefined;
      if (stemRole && (stemIndex === undefined || stemIndex < 0)) {
        return { error: `no track with track_id ${stemRole}` };
      }
      const mixerStates = trackStates.deriveTrackStates(pattern);
      if (sendsOff) {
        for (const state of mixerStates) {
          state.sendA = 0;
          state.sendB = 0;
        }
      }
      if (soloRole) {
        const soloIndex = pattern.tracks.findIndex((track) => track.track_id === soloRole);
        if (soloIndex < 0) return { error: `no track with track_id ${soloRole}` };
        mixerStates[soloIndex] = { ...mixerStates[soloIndex], solo: true };
      }
      const buffer = await wav.renderPatternOffline(pattern, {
        ...(flags.noBusComp ? { masterBusCompEnabled: false } : {}),
        ...(flags.noFxRack ? { bypassFxRack: true } : {}),
        ...(flags.directOut ? { directOut: true } : {}),
        ...(flags.limiterCeilingDb === "" ? {} : { limiterCeilingDb: Number(flags.limiterCeilingDb) }),
        ...(flags.reverbHpf === "" ? {} : { reverbSendHighpassHz: Number(flags.reverbHpf) }),
        bars,
        seamlessLoop,
        trackStates: mixerStates,
        ...(stemIndex === undefined ? {} : { stemTrackIdx: stemIndex }),
      });
      const captures = captureEvents ? (globalThis.__gs1Captures ?? []) : [];
      const captureEnabled = Boolean(globalThis.__gs1CaptureEnabled);
      const captureFlag = Boolean(globalThis.__gs1Capture);
      const sameRealm = captureFlag === flagSetImmediately;
      const bytes = new Uint8Array(wav.encodeAudioBufferToWav(buffer));
      const chunk = 1 << 15;
      const parts = [];
      for (let i = 0; i < bytes.length; i += chunk) {
        parts.push(String.fromCharCode.apply(null, bytes.subarray(i, i + chunk)));
      }
      const binary = parts.join("");
      return {
        base64: btoa(binary),
        seconds: Number(buffer.duration.toFixed(2)),
        frames: buffer.length,
        sampleRate: buffer.sampleRate,
        channels: buffer.numberOfChannels,
        limiterKind: null,
        reverbHpfEffective: globalThis.__reverbHpfEffective ?? null,
        bpm: pattern.bpm,
        tracks: pattern.tracks.length,
        mix: mix.GENRE_MIX_RESOLVED[genreId]
          ? Object.fromEntries(
              Object.entries(mix.GENRE_MIX_RESOLVED[genreId]).map(([id, t]) => [id, Number(t.pan.toFixed(3))])
            )
          : null,
        ...(captureEvents ? { captures, pageSearch, captureFlag, captureEnabled } : {}),
      };
    },
    { genreId: genre, bars, seamlessLoop, noGs1, stemRole, soloRole, gs1Param, sendsOff, noNoteOff, captureEvents, raw }
  );
  await browser.close();
  if (result.error) throw new Error(result.error);
  if (process.argv.some((a) => a.startsWith("--reverb-hpf")) || process.env.GROOVE_PRINT_REVERB_HPF) {
    console.log(`reverb send high-pass in this render: ${result.reverbHpfEffective} Hz`);
  }
  if (captureEvents && capturesOut) {
    const captures = result.captures ?? [];
    fs.writeFileSync(capturesOut, JSON.stringify(captures, null, 1));
    console.log(
      `captured ${captures.length} event(s) -> ${capturesOut} (page search "${result.pageSearch}", pool/exporter flag ` +
        `${result.captureEnabled}, page global ${result.captureFlag})`
    );
  }
  const bytes = Buffer.from(result.base64, "base64");
  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.writeFileSync(out, bytes);
  const peak = (() => {
    const riff = bytes.subarray(0, 4).toString("ascii");
    const wave = bytes.subarray(8, 12).toString("ascii");
    return `${riff}/${wave}`;
  })();
  console.log(
    `✅ ${genre}: ${result.seconds}s, ${result.channels}ch @ ${result.sampleRate} Hz, ${result.tracks} tracks, ` +
      `${(bytes.length / 1048576).toFixed(2)} MB -> ${out} (${peak})`
  );
  console.log(`   pans: ${JSON.stringify(result.mix)}`);
} catch (error) {
  console.error(`❌ ${error.message}`);
  if (serverLog) console.error(serverLog.split("\n").slice(-6).join("\n"));
  exitCode = 1;
} finally {
  server.kill("SIGTERM");
}
process.exit(exitCode);
