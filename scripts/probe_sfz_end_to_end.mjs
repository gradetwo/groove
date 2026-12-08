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
const browser = await chromium.launch({ args: ["--no-sandbox"] });
const fail = async (message) => {
  console.error(`❌ ${message}`);
  await browser.close().catch(() => {});
  server.kill("SIGTERM");
  process.exit(1);
};
try {
  await waitForServer();
  const page = await browser.newPage();
  page.on("console", (msg) => {
    if (/MasterLimiter|Gs1/.test(msg.text())) process.stdout.write(`  [page] ${msg.text()}\n`);
  });
  await page.route("**/__arrangement_probe__.html", (route) =>
    route.fulfill({ contentType: "text/html", body: '<!doctype html><html><head><meta charset="utf-8"></head><body></body></html>' })
  );
  await page.goto(`${base}/__arrangement_probe__.html`, { waitUntil: "domcontentloaded", timeout: 60000 });
  const manifestText = await (await fetch("https://groove.wangda.today/samples/manifest.json")).text();
  console.log(`   e2e : manifest fetched in Node — ${manifestText.length} bytes, json=${manifestText.trimStart().startsWith("{")}`);
  const result = await page.evaluate(async (manifestText) => {
    const log = [];
    const [catalogue, instrument, loaderModule, graph, manifestModule] = await Promise.all([
      import("/src/data/sampleCatalogue.ts"),
      import("/src/audio/sfz/instrument.ts"),
      import("/src/audio/sampleLoader.ts"),
      import("/src/audio/browserSampleGraph.ts"),
      import("/src/data/sampleManifest.ts"),
    ]);
    log.push(`manifest: ${manifestText.length} bytes, json=${manifestText.trimStart().startsWith("{")}`);
    const root = "https://r2mirror.groove.wangda.today";
    const { assets, problems } = catalogue.catalogueFromManifestText(manifestText, root);
    log.push(`catalogue: ${assets.length} asset(s), problems ${problems.length}`);
    const kit = assets.find((asset) => asset.assetId === "virtuosity-drums-basic");
    if (!kit) return { ok: false, log: [...log, "no virtuosity-drums-basic in the catalogue"] };
    log.push(`sfz url: ${kit.sfz.url} | fallback: ${kit.sfz.fallbackUrl ?? "(none)"}`);
    const requests = [];
    const includesModule = await import("/src/audio/sfz/remoteIncludes.ts");
    const parseModule = await import("/src/audio/sfz/parse.ts");
    const sfzHead = await (await fetch(kit.sfz.url)).text();
    const programPath = kit.sfz.path ?? "";
    const base = programPath ? kit.sfz.url.slice(0, kit.sfz.url.length - programPath.length) : kit.sfz.url;
    log.push(`base: ${base}`);
    const expanded = await includesModule.expandRemoteIncludes(sfzHead, {
      fetchText: async (url) => {
        const response = await fetch(url);
        if (requests.length < 12) requests.push(`${response.status} ${url.replace(base, "")}`);
        if (!response.ok) throw new Error(`${response.status} from ${url}`);
        return response.text();
      },
      programUrl: kit.sfz.path ?? kit.sfz.url,
      baseUrl: base,
    });
    const regions = parseModule.parseSfz(expanded.text);
    log.push(`expand: included ${expanded.included.length}, missing ${expanded.missing.length}, problems ${expanded.problems.length}, regions ${regions.length}`);
    log.push(`waves: ${expanded.waves.length}`);
    expanded.waves.forEach((wave, index) => log.push(`  wave ${index + 1}: fetched ${wave.fetched.length}, failed ${wave.failed.length}, missing after ${wave.missingAfter}`));
    for (const request of requests) log.push(`  fetch: ${request}`);
    for (const problem of expanded.problems.slice(0, 2)) log.push(`  problem: ${problem}`);
    log.push(`sfz entry: ${sfzHead.length} bytes from the source, includes ${(sfzHead.match(/^\s*#include/gm) ?? []).length}`);
    const context = new OfflineAudioContext(1, 44100, 44100);
    const loader = loaderModule.createSampleLoader(graph.browserSampleDecoder(context), assets);
    let loaded;
    try {
      loaded = await loader.loadNote("virtuosity-drums-basic", 38);
    } catch (error) {
      log.push(`loadNote threw: ${error instanceof Error ? error.message : String(error)}`);
      return { ok: false, log };
    }
    const buffer = loaded.buffer;
    const data = buffer.getChannelData(0);
    let peak = 0;
    for (let i = 0; i < data.length; i += 1) peak = Math.max(peak, Math.abs(data[i]));
    log.push(`decoded: ${buffer.length} frames, ${buffer.numberOfChannels} channel(s), peak ${peak.toFixed(6)}`);
    log.push(`resolved: ${loaded.samplePath} at ratio ${loaded.ratio.toFixed(4)}${loaded.rootKey === undefined ? "" : `, root ${loaded.rootKey}`}${loaded.oneShot ? ", one-shot" : ""}${loaded.group === undefined ? "" : `, group ${loaded.group}`}`);
    return { ok: peak > 0, log, frames: buffer.length, peak };
  }, manifestText);
  for (const line of result.log ?? []) console.log(`   e2e : ${line}`);
  console.log(result.ok ? `   e2e : ✅ REAL SOUND — ${result.frames} frames, peak ${result.peak}` : "   e2e : ❌ no signal");
  process.exitCode = result.ok ? 0 : 1;
} finally {
  await browser.close().catch(() => undefined);
  server.kill("SIGTERM");
}
