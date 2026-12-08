import fs from "node:fs";
import path from "node:path";
import { spawn } from "node:child_process";
import { chromium } from "playwright";
const ROOT = process.cwd();
const port = Number((process.argv.slice(2).find((a) => a.startsWith("--port=")) ?? "--port=3191").split("=")[1]);
if (!fs.existsSync(path.join(ROOT, "node_modules", "vite", "bin", "vite.js"))) {
  console.error("❌ No node_modules — run `npm ci` first.");
  process.exit(1);
}
const viteBin = path.join(ROOT, "node_modules/vite/bin/vite.js");
const server = spawn(process.execPath, [viteBin, "--port", String(port), "--strictPort"], { cwd: ROOT, stdio: ["ignore", "pipe", "pipe"] });
server.stdout.on("data", () => {});
server.stderr.on("data", () => {});
const base = `http://127.0.0.1:${port}`;
const log = (...parts) => console.log("  rec :", ...parts);
let browser;
let failed = false;
try {
  for (let attempt = 0; attempt < 60; attempt += 1) {
    try {
      await fetch(base, { signal: AbortSignal.timeout(1000) });
      break;
    } catch {
      await new Promise((resolve) => setTimeout(resolve, 500));
    }
  }
  browser = await chromium.launch();
  const page = await browser.newPage();
  await page.goto(base, { waitUntil: "domcontentloaded" });
  const result = await page.evaluate(async () => {
    const { captureWithBrowser } = await import("/src/audio/captureBrowser.ts");
    const { createMemoryRecordingStore } = await import("/src/audio/recordingStore.ts");
    const store = createMemoryRecordingStore();
    const diagnostics = {
      isSecureContext: window.isSecureContext,
      hasMediaDevices: typeof navigator.mediaDevices === "object" && navigator.mediaDevices !== null,
      hasGetUserMedia: typeof navigator.mediaDevices?.getUserMedia === "function",
      hasMediaRecorder: typeof MediaRecorder !== "undefined",
      origin: location.origin,
    };
    const { isRecordingSupported } = await import("/src/audio/captureBrowser.ts");
    const supported = isRecordingSupported();
    const raw = await navigator.mediaDevices .getUserMedia({ audio: true })
      .then(() => "ok")
      .catch((error) => `${error?.name ?? "?"}: ${error?.message ?? "?"}`);
    const outcome = await captureWithBrowser(store, { source: "audio", recordedAt: Date.now() });
    return { diagnostics, supported, raw, outcome, stored: await store.list() };
  });
  log(`diagnostics: ${JSON.stringify(result.diagnostics)}`);
  log(`isRecordingSupported(): ${result.supported}`);
  log(`getUserMedia rejects with: ${result.raw}`);
  log(`outcome: ok=${result.outcome.ok} refusal=${result.outcome.refusal ?? "-"}`);
  const named = ["no-device", "permission-denied", "unsupported", "unavailable", "failed"];
  if (result.outcome.ok) {
    failed = true;
    log("❌ a capture succeeded with no microphone — the stream was never requested or the refusal was ignored");
  } else if (!named.includes(result.outcome.refusal)) {
    failed = true;
    log(`❌ the refusal was not named: ${result.outcome.refusal}`);
  } else if (!result.outcome.summary || result.outcome.summary.length < 10) {
    failed = true;
    log(`❌ the refusal carries no readable summary: ${JSON.stringify(result.outcome.summary)}`);
  } else if (result.stored.length !== 0) {
    failed = true;
    log(`❌ a take was stored despite the refusal: ${result.stored.join(", ")}`);
  } else {
    log(`✅ REFUSED BY NAME — ${result.outcome.refusal}: ${result.outcome.summary}`);
  }
} catch (error) {
  failed = true;
  log(`❌ ${error instanceof Error ? error.message : String(error)}`);
} finally {
  await browser?.close().catch(() => undefined);
  server.kill("SIGTERM");
  process.exitCode = failed ? 1 : 0;
}
