#!/usr/bin/env node
import http from "node:http";
import path from "node:path";
import fs from "node:fs";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const playwright = require("playwright");
const argv = process.argv.slice(2);
const argOf = (name, fallback) => {
  const found = argv.find((entry) => entry.startsWith(`--${name}=`));
  return found === undefined ? fallback : found.slice(name.length + 3);
};
const ROOT = path.resolve(argOf("root", process.cwd()));
const OUT = path.resolve(ROOT, argOf("out", "e2e-out"));
const DELAYS = argOf("delays", "100,500,900") .split(",")
  .map((value) => Number(value.trim()))
  .filter((value) => Number.isFinite(value) && value >= 0);
const PROJECT_NAME = "Autosave Flush Probe";
const BASE_BPM = 120;
if (!fs.existsSync(path.join(ROOT, "dist", "index.html"))) {
  console.error(`❌ No built app under ${ROOT}/dist — build it first.`);
  process.exit(1);
}
fs.mkdirSync(OUT, { recursive: true });
const MIME = {
  ".html": "text/html",
  ".js": "text/javascript",
  ".mjs": "text/javascript",
  ".css": "text/css",
  ".json": "application/json",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".svg": "image/svg+xml",
  ".ico": "image/x-icon",
  ".woff2": "font/woff2",
  ".wasm": "application/wasm",
};
const server = http.createServer((req, res) => {
  const url = req.url.split("?")[0];
  const rel = url === "/" ? "/index.html" : url;
  const file = path.join(ROOT, "dist", rel);
  if (!file.startsWith(path.join(ROOT, "dist")) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
    res.writeHead(200, { "content-type": "text/html" });
    fs.createReadStream(path.join(ROOT, "dist", "index.html")).pipe(res);
    return;
  }
  res.writeHead(200, { "content-type": MIME[path.extname(file)] ?? "application/octet-stream" });
  fs.createReadStream(file).pipe(res);
});
await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
const base = `http://127.0.0.1:${server.address().port}`;
const browser = await playwright.chromium.launch({ args: ["--no-sandbox"] });
const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
await context.addInitScript(() => {
  try {
    localStorage.setItem("groove_onboarding_completed", "true");
    localStorage.setItem("groove_audio_started", "1");
    localStorage.setItem("groove_language", "en");
  } catch {
    /* disabled */
  }
  const record = (kind, detail) => {
    try {
      const list = JSON.parse(sessionStorage.getItem("__probeEvents") || "[]");
      list.push({ kind, detail, at: Math.round(performance.now()), wall: Date.now() });
      sessionStorage.setItem("__probeEvents", JSON.stringify(list));
    } catch {
      /* quota / disabled */
    }
  };
  window.__probeRecord = record;
  const describe = (value) => {
    if (value === null || typeof value !== "object") return value ?? null;
    const record_ = value;
    return { id: record_.id ?? null, name: record_.name ?? null, bpm: record_.arrangement?.bpm ?? null, keys: Object.keys(record_).slice(0, 8) };
  };
  const patch = (proto, name, kind) => {
    const original = proto[name];
    if (typeof original !== "function") return;
    proto[name] = function patched(...args) {
      try {
        record(kind, {
          target: this && this.name !== undefined ? this.name : null,
          arg: kind.startsWith("idb.") ? args[0] ?? null : describe(args[0]),
          version: kind === "idb.open" ? args[1] ?? null : undefined,
        });
      } catch {
        /* logging must never change the app's behaviour */
      }
      return original.apply(this, args);
    };
  };
  patch(IDBObjectStore.prototype, "put", "put");
  patch(IDBObjectStore.prototype, "add", "add");
  patch(IDBFactory.prototype, "open", "idb.open");
  if (typeof IDBFactory.prototype.databases === "function") patch(IDBFactory.prototype, "databases", "idb.databases");
  window.addEventListener("pagehide", (event) => record("pagehide", { persisted: event.persisted }));
  window.addEventListener("beforeunload", () => record("beforeunload", {}));
  document.addEventListener("visibilitychange", () => record("visibilitychange", { state: document.visibilityState }));
  window.__probeStore = {
    db: null,
    async connect() {
      if (this.db !== null) return this.db;
      this.db = await new Promise((resolve, reject) => {
        const request = window.indexedDB.open("groove_projects_db", 2);
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });
      return this.db;
    },
    async read() {
      const db = await this.connect();
      if (!db.objectStoreNames.contains("arrangements_v2")) return { note: "no arrangements_v2 store" };
      const records = await new Promise((resolve, reject) => {
        const tx = db.transaction("arrangements_v2", "readonly");
        const request = tx.objectStore("arrangements_v2").getAll();
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });
      const pointer = JSON.parse(window.localStorage.getItem("groove_active_arrangement_v2") ?? "null");
      const all = Array.isArray(records) ? records : [];
      const record_ = all.find((entry) => entry.id === pointer?.id) ?? all[0];
      return {
        pointerId: pointer?.id ?? null,
        recordCount: all.length,
        record: record_ === undefined ? null : { id: record_.id, name: record_.name, bpm: record_.arrangement?.bpm ?? null },
        allBpms: all.map((entry) => ({ id: entry.id, bpm: entry.arrangement?.bpm ?? null })),
      };
    },
  };
});
const page = await context.newPage();
const result = { root: ROOT, projectName: PROJECT_NAME, delays: DELAYS, runs: [] };
const fail = async (message, detail) => {
  console.error(`❌ ${message}`);
  if (detail !== undefined) console.error(JSON.stringify(detail, null, 2));
  console.log(JSON.stringify(result, null, 2));
  await browser.close();
  server.close();
  process.exit(1);
};
const readStored = () => page.evaluate(() => window.__probeStore.read());
const readDomTempo = () => page.locator('[data-testid="arrangement-tempo"]').inputValue();
const readEvents = () =>
  page.evaluate(() => {
    const events = JSON.parse(sessionStorage.getItem("__probeEvents") || "[]");
    return {
      load: { timeOrigin: Math.round(performance.timeOrigin), navigationType: performance.getEntriesByType("navigation")[0]?.type ?? null },
      puts: events.filter((entry) => entry.kind === "put" || entry.kind === "add"),
      opens: events.filter((entry) => entry.kind === "idb.open" || entry.kind === "idb.databases"),
      lifecycle: events.filter((entry) => ["pagehide", "beforeunload", "visibilitychange"].includes(entry.kind)),
      all: events,
    };
  });
const clearEvents = () =>
  page.evaluate(() => {
    sessionStorage.setItem("__probeEvents", "[]");
  });
try {
  await page.goto(`${base}/new`, { waitUntil: "domcontentloaded" });
  await page.waitForSelector('[data-testid="new-project-panel-v2"], [data-testid="arrangement-view-v2"]', { timeout: 30000 });
  if ((await page.locator('[data-testid="new-project-panel-v2"]').count()) > 0) {
    await page.locator('[data-testid="new-project-name"]').fill(PROJECT_NAME);
    await page.click('[data-testid="new-project-create"]');
  }
  await page.waitForSelector('[data-testid="arrangement-view-v2"]', { timeout: 30000 });
  await page.waitForSelector('[data-testid="arrangement-tempo"]', { timeout: 15000 });
  await page.waitForTimeout(1500);
  const created = await readStored();
  if (created.record === null) await fail("no arrangement record was stored after Create", created);
  result.created = created;
  for (let index = 0; index < DELAYS.length; index += 1) {
    const delay = DELAYS[index];
    const typed = BASE_BPM + 7 + index;
    const before = { stored: await readStored(), dom: await readDomTempo() };
    await clearEvents();
    await page.locator('[data-testid="arrangement-tempo"]').fill(String(typed));
    const domAtEdit = await readDomTempo();
    const setWall = Date.now();
    await page.waitForTimeout(delay);
    const domBeforeReload = await readDomTempo();
    const reloadWall = Date.now();
    await page.reload({ waitUntil: "domcontentloaded" });
    await page.waitForSelector('[data-testid="arrangement-view-v2"]', { timeout: 30000 });
    await page.waitForSelector('[data-testid="arrangement-tempo"]', { timeout: 15000 });
    const domAfter = await readDomTempo();
    const storedAfter = await readStored();
    const events = await readEvents();
    await page.waitForTimeout(1000);
    const storedSettled = await readStored();
    const run = {
      delayMs: delay,
      typedBpm: typed,
      timing: { setWall, reloadWall, msBetweenEditAndReload: reloadWall - setWall, domAtEdit, domBeforeReload, domAfter },
      before,
      after: { dom: domAfter, stored: storedAfter, storedSettled },
      storedBpm: storedSettled.record?.bpm ?? null,
      kept: (storedSettled.record?.bpm ?? null) === typed,
      events: { puts: events.puts, opens: events.opens, lifecycle: events.lifecycle, load: events.load },
    };
    result.runs.push(run);
    const putSummary = run.events.puts.map((entry) => `${entry.detail?.arg?.id ?? "?"}@bpm=${entry.detail?.arg?.bpm ?? "?"}`);
    console.log(
      `delay=${delay}ms typed=${typed} domAfter=${domAfter} storedBpm=${run.storedBpm} → ${run.kept ? "KEPT" : "LOST"}` +
        ` | puts during window: [${putSummary.join(", ")}]` +
        ` | lifecycle: [${run.events.lifecycle.map((entry) => entry.kind).join(", ")}]` +
        ` | idb.open: ${run.events.opens.filter((entry) => entry.kind === "idb.open").length}`
    );
  }
  const lost = result.runs.filter((run) => !run.kept);
  result.ok = lost.length === 0;
  result.verdict = result.ok
    ? `every delay survived: ${result.runs.map((run) => `${run.delayMs}ms`).join(", ")}`
    : `lost inside the window: ${lost.map((run) => `${run.delayMs}ms (typed ${run.typedBpm}, stored ${run.storedBpm})`).join(", ")}`;
  await page.screenshot({ path: path.join(OUT, "autosave-flush-after.png") });
  console.log(JSON.stringify(result, null, 2));
  if (!result.ok) {
    console.error(`\n❌ autosave flush criterion RED — ${result.verdict}`);
    await browser.close();
    server.close();
    process.exit(1);
  }
  console.log(`\n✅ autosave flush criterion GREEN — ${result.verdict}`);
} catch (err) {
  await fail(err instanceof Error ? err.message : String(err));
} finally {
  await browser.close();
  server.close();
}
