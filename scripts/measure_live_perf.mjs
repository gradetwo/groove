#!/usr/bin/env node
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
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
    console.error(`\u274c Could not load Playwright: ${primaryError.message}`);
    process.exit(1);
  }
}
const argv = process.argv.slice(2);
const argValue = (flag, fallback) => {
  const i = argv.indexOf(flag);
  return i !== -1 && argv[i + 1] ? argv[i + 1] : fallback;
};
const DEFAULT_URL = "https://silent-river-9229.gradetwo.workers.dev";
let targetUrl = argValue("--url", process.env.PERF_TARGET_URL || DEFAULT_URL);
const maxGenreChunks = Number(argValue("--max-genre-chunks", "1"));
let localServer = null;
const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".png": "image/png",
  ".svg": "image/svg+xml",
  ".ico": "image/x-icon",
  ".xml": "application/xml; charset=utf-8",
  ".txt": "text/plain; charset=utf-8",
  ".woff2": "font/woff2",
};
function fileForRequest(url) {
  const distDir = path.join(process.cwd(), "dist");
  let rel = (url || "/").split("?")[0];
  try {
    rel = decodeURIComponent(rel);
  } catch {
    /* a malformed escape is not a route; fall through to the 404 below */
  }
  const candidate = path.join(distDir, rel);
  if (candidate.startsWith(distDir) && fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
    return candidate;
  }
  if (path.extname(rel)) return null;
  const index = path.join(distDir, "index.html");
  return fs.existsSync(index) ? index : null;
}
function startStaticServer() {
  return new Promise((resolve) => {
    const server = http.createServer((req, res) => {
      const file = fileForRequest(req.url);
      if (!file) {
        res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
        res.end("not found");
        return;
      }
      res.writeHead(200, { "Content-Type": MIME[path.extname(file)] || "application/octet-stream", "Cache-Control": "no-cache" });
      fs.createReadStream(file).pipe(res);
    });
    server.listen(0, () => resolve({ server, port: server.address().port }));
  });
}
export const PROFILES = [
  { name: "Desktop 1440x900", path: "/", viewport: { width: 1440, height: 900 }, mobile: false, cpu: 1, network: null },
  {
    name: "Mobile 390x844 (4G + 4x CPU)",
    path: "/m",
    viewport: { width: 390, height: 844 },
    mobile: true,
    cpu: 4,
    network: { download: 1.6 * 1024 * 1024 / 8, upload: 750 * 1024 / 8, latency: 150 },
  },
];
export function countGenreChunks(urls) {
  return urls.filter((url) => /\bgenre-[^/]*\.js$/.test(url)).map((url) => url.split("/").pop());
}
export function profileTargetUrl(base, profile) {
  return base.replace(/\/+$/, "") + (profile.path || "/");
}
export async function measure(browser, profile, base) {
  const context = await browser.newContext({ viewport: profile.viewport, isMobile: profile.mobile, hasTouch: profile.mobile, deviceScaleFactor: profile.mobile ? 3 : 1 });
  const page = await context.newPage();
  if (profile.cpu > 1) {
    const client = await context.newCDPSession(page);
    await client.send("Emulation.setCPUThrottlingRate", { rate: profile.cpu });
  }
  const resources = [];
  page.on("response", async (response) => {
    try {
      const request = response.request();
      const headers = response.headers();
      const size = Number(headers["content-length"] || 0);
      resources.push({ url: response.url(), type: request.resourceType(), status: response.status(), bytes: Number.isFinite(size) ? size : 0, cacheControl: headers["cache-control"] || "" });
    } catch {
      /* response already gone */
    }
  });
  if (profile.network) {
    const client = await context.newCDPSession(page);
    await client.send("Network.enable");
    await client.send("Network.emulateNetworkConditions", { offline: false, latency: profile.network.latency, downloadThroughput: profile.network.download, uploadThroughput: profile.network.upload });
  }
  const url = profileTargetUrl(base, profile);
  const started = Date.now();
  await page.goto(url, { waitUntil: "load", timeout: 60000 });
  await page.waitForLoadState("load", { timeout: 60000 });
  await page.waitForLoadState("networkidle", { timeout: 15000 }).catch(() => {
    /* a build with a long tail of requests is still measurable; the path check below decides */
  });
  const landedPath = new URL(page.url()).pathname.replace(/\/+$/, "") || "/";
  const expectedPath = (profile.path || "/").replace(/\/+$/, "") || "/";
  if (landedPath !== expectedPath) {
    await context.close();
    throw new Error(
      `${profile.name} navigated to ${landedPath}, but this profile measures ${expectedPath}; ` +
        `the measurement would not be of the surface it names`
    );
  }
  const metrics = await page.evaluate(
    () =>
      new Promise((resolve) => {
        const nav = performance.getEntriesByType("navigation")[0];
        const paints = performance.getEntriesByType("paint");
        const fcpEntry =
          paints.find((p) => p.name === "first-contentful-paint") ||
          performance.getEntriesByName("first-contentful-paint")[0] ||
          null;
        const firstPaintEntry = paints.find((p) => p.name === "first-paint") || null;
        const fcp = fcpEntry ? fcpEntry.startTime : firstPaintEntry ? firstPaintEntry.startTime : null;
        const fcpIsFirstPaintFallback = !fcpEntry && !!firstPaintEntry;
        let lcp = null;
        let cls = 0;
        try {
          new PerformanceObserver((list) => {
            const entries = list.getEntries();
            lcp = entries[entries.length - 1].startTime;
          }).observe({ type: "largest-contentful-paint", buffered: true });
          new PerformanceObserver((list) => {
            for (const entry of list.getEntries()) {
              if (!entry.hadRecentInput) cls += entry.value;
            }
          }).observe({ type: "layout-shift", buffered: true });
        } catch {
          /* older engines */
        }
        setTimeout(() => {
          const entries = performance.getEntriesByType("resource");
          const transferred = entries.reduce((sum, r) => sum + (r.transferSize || 0), 0);
          const byType = {};
          for (const entry of entries) {
            const kind = entry.initiatorType || "other";
            byType[kind] = (byType[kind] || 0) + (entry.transferSize || 0);
          }
          const sizeByUrl = {};
          for (const entry of entries) sizeByUrl[entry.name] = entry.transferSize || 0;
          resolve({
            fcp,
            lcp,
            cls,
            fcpFallback: fcpIsFirstPaintFallback,
            sizeByUrl,
            domContentLoaded: nav ? nav.domContentLoadedEventEnd : null,
            loadEvent: nav ? nav.loadEventEnd : null,
            resourceCount: entries.length,
            transferredBytes: transferred,
            byType,
          });
        }, 2500);
      })
  );
  const wallMs = Date.now() - started;
  const sizeByUrl = metrics.sizeByUrl || {};
  const bytesOfType = (type) =>
    resources.filter((r) => r.type === type).reduce((sum, r) => sum + (sizeByUrl[r.url] || 0), 0);
  const jsBytes = bytesOfType("script");
  const cssBytes = bytesOfType("stylesheet");
  const imageBytes = bytesOfType("image");
  const genreChunks = countGenreChunks(resources.map((r) => r.url));
  await context.close();
  return {
    profile: profile.name,
    path: profile.path,
    landedPath,
    fcp: metrics.fcp,
    fcpFallback: metrics.fcpFallback,
    lcp: metrics.lcp,
    cls: metrics.cls,
    dcl: metrics.domContentLoaded,
    load: metrics.loadEvent,
    wallMs,
    jsKb: jsBytes / 1024,
    cssKb: cssBytes / 1024,
    imageKb: imageBytes / 1024,
    totalTransferredKb: metrics.transferredBytes / 1024,
    resources: resources.length,
    genreChunksOnLoad: genreChunks.length,
    genreChunkNames: genreChunks,
  };
}
export function fmt(ms) {
  return ms === null || ms === undefined ? "n/a" : `${Math.round(ms)} ms`;
}
export function kb(bytes) {
  return `${bytes.toFixed(1)} KB`;
}
export function summarizeRun(results, failures, maxChunks) {
  const overBudget = results.filter((r) => r.genreChunksOnLoad > maxChunks);
  const lines = ["\n---------------------------------------------------------------"];
  for (const r of results) {
    lines.push(
      `\n${r.profile}  (${r.landedPath})`,
      `  FCP ${fmt(r.fcp)}${r.fcpFallback ? " (first-paint fallback)" : ""}   LCP ${fmt(r.lcp)}   CLS ${r.cls.toFixed(3)}`,
      `  DOMContentLoaded ${fmt(r.dcl)}   load ${fmt(r.load)}   wall ${fmt(r.wallMs)}`,
      `  transferred ${kb(r.totalTransferredKb)}  (JS ${kb(r.jsKb)}, CSS ${kb(r.cssKb)}, images ${kb(r.imageKb)}) over ${r.resources} requests`,
      `  genre chunks fetched on first load: ${r.genreChunksOnLoad} (max ${maxChunks})` +
        (r.genreChunkNames.length ? ` → ${r.genreChunkNames.join(", ")}` : "")
    );
  }
  for (const f of failures) lines.push(`\n${f.profile}\n  FAILED: ${f.error}`);
  const problems = [];
  for (const f of failures) problems.push(`${f.profile}: ${f.error}`);
  if (overBudget.length > 0) {
    problems.push(
      `A-01 regression: ${overBudget.map((r) => r.profile).join(", ")} fetched more than ${maxChunks} genre chunk(s) on first paint.`
    );
  }
  if (results.length === 0 && failures.length === 0) problems.push("no profile could be measured");
  const measured = results.map((r) => r.profile).join(", ") || "none";
  const ok = problems.length === 0;
  lines.push(
    ok
      ? `\n✅ measurement complete — ${results.length}/${results.length} profiles measured (${measured}; ≤${maxChunks} genre chunk(s) on first paint)`
      : `\n❌ measurement incomplete — ${results.length} profile(s) measured (${measured}), ${failures.length} failed:\n  - ${problems.join("\n  - ")}`
  );
  return { ok, lines, problems };
}
export async function run({ browser, base, profiles = PROFILES, maxChunks = maxGenreChunks }) {
  const results = [];
  const failures = [];
  for (const profile of profiles) {
    process.stdout.write(`\u23f3 ${profile.name} ... `);
    try {
      const result = await measure(browser, profile, base);
      results.push(result);
      console.log(`FCP ${fmt(result.fcp)} | LCP ${fmt(result.lcp)} | CLS ${result.cls.toFixed(3)}`);
    } catch (err) {
      const error = err && err.message ? err.message : String(err);
      failures.push({ profile: profile.name, error });
      console.log(`FAILED: ${error}`);
    }
  }
  return { results, failures, summary: summarizeRun(results, failures, maxChunks) };
}
export async function main() {
  if (argv.includes("--local")) {
    const { server, port } = await startStaticServer();
    localServer = server;
    targetUrl = `http://127.0.0.1:${port}`;
  }
  console.log("===============================================================");
  console.log("  \ud83d\udcc8 GROOVE LAB live performance measurement");
  console.log(`  target: ${targetUrl}`);
  for (const profile of PROFILES) {
    console.log(`  ${profile.name} → ${profileTargetUrl(targetUrl, profile)}`);
  }
  console.log("===============================================================\n");
  let exitCode = 0;
  const browser = await loadPlaywright().chromium.launch({ args: ["--no-sandbox"] });
  try {
    const { results, failures, summary } = await run({ browser, base: targetUrl });
    for (const line of summary.lines) console.log(line);
    console.log("\n===============================================================");
    if (!summary.ok) exitCode = 1;
    if (argv.includes("--local")) {
      console.log("   note: the local static server does not compress, so byte figures are raw, not transfer size.");
    }
    if (failures.length > 0 && exitCode === 0) exitCode = 1;
    if (results.length === 0 && exitCode === 0) exitCode = 1;
  } finally {
    await browser.close();
    if (localServer) {
      localServer.close();
      localServer = null;
    }
  }
  return exitCode;
}
const invokedDirectly = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
if (invokedDirectly) {
  main()
    .then((code) => {
      if (code) process.exitCode = code;
    })
    .catch((err) => {
      console.error(`\u274c ${err && err.message ? err.message : err}`);
      process.exitCode = 1;
    });
}
