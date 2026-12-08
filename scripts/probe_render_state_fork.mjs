#!/usr/bin/env node
import path from "node:path";
import { spawn } from "node:child_process";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const ROOT = process.cwd();
const argv = process.argv.slice(2);
const argValue = (flag, fallback) => {
  const inline = argv.find((a) => a.startsWith(`${flag}=`));
  if (inline) return inline.slice(flag.length + 1);
  const i = argv.indexOf(flag);
  return i !== -1 && argv[i + 1] ? argv[i + 1] : fallback;
};
const genreId = argValue("--genre", "chicago-house");
const rounds = Math.max(2, Number(argValue("--rounds", "5")) || 5);
const port = Number(argValue("--port", "3186"));
const { chromium } = require("playwright");
const viteBin = path.join(ROOT, "node_modules/vite/bin/vite.js");
const server = spawn(process.execPath, [viteBin, "--port", String(port), "--strictPort"], { cwd: ROOT, stdio: ["ignore", "pipe", "pipe"] });
server.stderr.on("data", () => {});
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
const browser = await chromium.launch({ args: ["--no-sandbox"] });
try {
  await waitForServer();
  const page = await browser.newPage();
  page.on("console", (msg) => {
    if (/MasterLimiter|Gs1/i.test(msg.text())) process.stdout.write(`  [page] ${msg.text()}\n`);
  });
  await page.route("**/__diag_probe__.html", (route) =>
    route.fulfill({ contentType: "text/html", body: '<!doctype html><html><head><meta charset="utf-8"></head><body></body></html>' })
  );
  await page.goto(`${base}/__diag_probe__.html`, { waitUntil: "domcontentloaded", timeout: 60000 });
  const body = page.evaluate(
    async ({ id, rounds: n }) => {
      const [wav, genresModule, mixModule, loudness, trackUtils] = await Promise.all([
        import("/src/audio/WavExporter.ts"),
        import("/src/data/genres/index.ts"),
        import("/src/data/genreMix.ts"),
        import("/src/test/helpers/loudness.ts"),
        import("/src/utils/trackUtils.ts"),
      ]);
      const genre = genresModule.ALL_GENRES.find((g) => g.id === id);
      const drumKit = trackUtils.getDefaultDrumKitForGenre(genre);
      const out = [];
      for (let r = 0; r < n; r++) {
        const kinds = new Set();
        let hostFailures = 0;
        const perRepeat = [];
        for (let k = 0; k < 2; k++) {
          const buffer = await wav.renderPatternOffline(mixModule.applyGenreMixDefaults(genre.sequencer_pattern, id), {
            bars: 3,
            drumKit,
            loudnessTrimDb: 0,
            onLimiterKind: (kind) => kinds.add(kind),
            onGs1HostFailures: (count) => {
              hostFailures = Math.max(hostFailures, count);
            },
          });
          const channels = [];
          for (let c = 0; c < buffer.numberOfChannels; c++) channels.push(buffer.getChannelData(c));
          const measured = loudness.measureLoudness(channels, buffer.sampleRate);
          perRepeat.push({ lufs: measured.integratedLufs, truePeak: measured.truePeakDb, rms: loudness.sampleRmsDb(channels) });
        }
        out.push({ round: r, perRepeat: [...perRepeat], kinds: [...kinds], hostFailures });
      }
      return out;
    },
    { id: genreId, rounds }
  );
  const rows = await body;
  console.log(`\n=== ${genreId}: ${rounds} rounds × 2 repeats, one page ===\n`);
  for (const row of rows) {
    const [a, b] = row.perRepeat;
    console.log(
      `  round ${row.round}  a ${a.lufs.toFixed(3)}  b ${b.lufs.toFixed(3)}  ` +
        `|Δ| ${Math.abs(a.lufs - b.lufs).toFixed(3)} dB   tp ${a.truePeak.toFixed(2)}/${b.truePeak.toFixed(2)}   ` +
        `rms ${a.rms.toFixed(2)}/${b.rms.toFixed(2)}   limiter ${row.kinds.join("+")}  gs1Fail ${row.hostFailures}`
    );
  }
  const all = rows.flatMap((r) => r.perRepeat.map((p) => p.lufs));
  const spread = Math.max(...all) - Math.min(...all);
  console.log(
    `\n   ${all.length} renders: min ${Math.min(...all).toFixed(3)}  max ${Math.max(...all).toFixed(3)}  ` +
      `spread ${spread.toFixed(3)} dB`
  );
} finally {
  await browser.close().catch(() => {});
  server.kill("SIGTERM");
}
