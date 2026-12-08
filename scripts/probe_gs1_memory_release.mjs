#!/usr/bin/env node
import { spawn } from "node:child_process";
import path from "node:path";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const ROOT = process.cwd();
const argv = process.argv.slice(2);
const argValue = (flag, fallback) => {
  const inline = argv.find((a) => a.startsWith(`${flag}=`));
  return inline ? inline.slice(flag.length + 1) : fallback;
};
const iterations = Math.max(10, Number(argValue("--iterations", "300")));
const port = Number(argValue("--port", "3198"));
const { chromium } = require("playwright");
const viteBin = path.join(ROOT, "node_modules", "vite", "bin", "vite.js");
const server = spawn(process.execPath, [viteBin, "--port", String(port), "--strictPort"], { cwd: ROOT, stdio: ["ignore", "pipe", "pipe"] });
server.stdout.on("data", () => {});
server.stderr.on("data", (chunk) => process.stderr.write(`  [vite] ${chunk}`));
const baseUrl = `http://127.0.0.1:${port}`;
const waitForServer = async () => {
  for (let i = 0; i < 120; i++) {
    try {
      const res = await fetch(baseUrl, { signal: AbortSignal.timeout(1000) });
      if (res.ok || res.status === 404) return;
    } catch {
      /* not up */
    }
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error("vite did not start");
};
const IN_PAGE_BUILD_HOSTS = async ({ mode, iterations: count }) => {
  const { createGs1Host } = await import("/src/audio/gs1/Gs1Host.ts");
  const failures = [];
  const hasClose = typeof new OfflineAudioContext(2, 44100, 44100).close === "function";
  const startedAt = performance.now();
  for (let i = 0; i < count; i += 1) {
    const context = new OfflineAudioContext(2, 44100, 44100);
    let host = null;
    try {
      host = await createGs1Host({ context });
      await host.ready;
    } catch (error) {
      failures.push({ iteration: i, message: String((error && error.message) || error).slice(0, 160) });
      host = null;
    }
    if (host && mode !== "keep") {
      try {
        host.dispose();
      } catch {
        /* already detached */
      }
    }
    if (mode === "dispose+close" || mode === "dispose+close+gc") {
      try {
        await context.close?.();
      } catch {
        /* not supported */
      }
    }
    host = null;
    if (/\+gc$/.test(mode) && typeof globalThis.gc === "function") globalThis.gc();
  }
  return {
    mode,
    hasClose,
    hasGc: typeof globalThis.gc === "function",
    built: count - failures.length,
    failures: failures.slice(0, 3),
    failureCount: failures.length,
    ms: Math.round(performance.now() - startedAt),
  };
};
await waitForServer();
console.log(`GS-1 memory release probe: ${iterations} hosts per policy, fresh browser per policy`);
for (const mode of ["keep", "keep+gc", "dispose", "dispose+gc", "dispose+close"]) {
  const browser = await chromium.launch({ args: ["--no-sandbox", "--js-flags=--expose-gc"] });
  try {
    const page = await browser.newPage();
    await page.route("**/__gs1_probe__.html", (route) =>
      route.fulfill({ contentType: "text/html", body: "<!doctype html><html><head><meta charset=\"utf-8\"><title>gs1 memory probe</title></head><body></body></html>" })
    );
    await page.goto(`${baseUrl}/__gs1_probe__.html`, { waitUntil: "domcontentloaded", timeout: 60000 });
    const result = await page.evaluate(IN_PAGE_BUILD_HOSTS, { mode, iterations });
    const first = result.failures[0];
    console.log(
      `  ${result.mode.padEnd(18)} built ${String(result.built).padStart(3)}/${iterations} in ${String(result.ms).padStart(6)} ms  ` +
        `(close: ${result.hasClose}, gc: ${result.hasGc})` +
        (first ? `\n      first failure at #${first.iteration}: ${first.message}` : "  no failures")
    );
  } finally {
    await browser.close().catch(() => {});
  }
}
server.kill("SIGTERM");
