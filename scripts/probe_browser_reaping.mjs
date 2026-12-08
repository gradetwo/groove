#!/usr/bin/env node
import { spawn } from "node:child_process";
import { existsSync, mkdtempSync, readdirSync, readlinkSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { installWatchdog } from "./lib/watchdog.mjs";
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const BUNDLE = path.join(ROOT, "dist-mcp", "groove-mcp.mjs");
const mode = (process.argv.find((value) => value.startsWith("--mode=")) ?? "--mode=stdin").slice("--mode=".length);
if (!["stdin", "signal", "kill"].includes(mode)) {
  console.error(`unknown --mode=${mode}; expected stdin, signal or kill`);
  process.exit(2);
}
if (!existsSync(BUNDLE)) {
  console.error(`❌ ${path.relative(ROOT, BUNDLE)} is missing — run \`npm run mcp:build\` first.`);
  process.exit(1);
}
function chromiumProcesses() {
  const found = [];
  for (const name of readdirSync("/proc")) {
    if (!/^\d+$/.test(name)) continue;
    let exe = "";
    try {
      exe = readlinkSync(`/proc/${name}/exe`);
    } catch {
      continue;
    }
    if (!/chrom(e|ium)/i.test(exe)) continue;
    let cwd = "";
    try {
      cwd = readlinkSync(`/proc/${name}/cwd`);
    } catch {
      cwd = "?";
    }
    found.push({ pid: Number(name), exe, cwd });
  }
  return found;
}
const baseline = new Set(chromiumProcesses().map((process) => process.pid));
const appeared = () => chromiumProcesses().filter((process) => !baseline.has(process.pid));
const ours = (processes) => processes.filter((process) => process.cwd === ROOT || process.cwd.startsWith(`${ROOT}/`) || process.cwd.includes("(deleted)"));
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const failures = [];
const check = (label, ok, detail = "") => {
  console.log(`${ok ? "✅" : "❌"} ${label}${detail ? ` — ${detail}` : ""}`);
  if (!ok) failures.push(label);
};
const outDir = mkdtempSync(path.join(os.tmpdir(), "groove-reap-"));
let child = null;
const cleanup = async () => {
  if (child && child.exitCode === null && child.signalCode === null) child.kill("SIGKILL");
  await sleep(500);
};
installWatchdog({ ms: 10 * 60_000, label: `probe_browser_reaping (${mode})`, onTimeout: cleanup });
class Client {
  constructor() {
    this.child = spawn(process.execPath, [BUNDLE], { cwd: ROOT, stdio: ["pipe", "pipe", "pipe"], env: { ...process.env, GROOVE_MCP_ROOT: ROOT, GROOVE_MCP_OUT: outDir } });
    this.buffer = "";
    this.pending = new Map();
    this.nextId = 1;
    this.child.stdout.on("data", (chunk) => {
      this.buffer += chunk.toString();
      let index;
      while ((index = this.buffer.indexOf("\n")) !== -1) {
        const line = this.buffer.slice(0, index).trim();
        this.buffer = this.buffer.slice(index + 1);
        if (!line) continue;
        let message;
        try {
          message = JSON.parse(line);
        } catch {
          continue;
        }
        const resolve = this.pending.get(message.id);
        if (resolve) {
          this.pending.delete(message.id);
          resolve(message);
        }
      }
    });
  }
  request(method, params, timeoutMs = 300_000) {
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error(`${method} timed out after ${timeoutMs}ms`)), timeoutMs);
      this.pending.set(id, (message) => {
        clearTimeout(timer);
        if (message.error) reject(new Error(`${method}: ${message.error.message}`));
        else resolve(message.result);
      });
      this.child.stdin.write(JSON.stringify({ jsonrpc: "2.0", id, method, params }) + "\n");
    });
  }
  notify(method, params) {
    this.child.stdin.write(JSON.stringify({ jsonrpc: "2.0", method, params }) + "\n");
  }
}
try {
  const client = new Client();
  child = client.child;
  await client.request("initialize", { protocolVersion: "2024-11-05", capabilities: {}, clientInfo: { name: "groove-reaping-probe", version: "1.0.0" } });
  client.notify("notifications/initialized", {});
  const rendered = await client.request("tools/call", { name: "render_audio", arguments: { genreId: "deep-house", bars: 1 } });
  const payload = JSON.parse(rendered?.content?.[0]?.text ?? "{}");
  check("the server really rendered a file (so a browser was started)", Boolean(payload.path), payload.path ?? JSON.stringify(payload).slice(0, 200));
  const during = appeared();
  console.log(`   browser processes that appeared during the render: ${during.length}`);
  for (const process of during) console.log(`     pid ${process.pid}  cwd=${process.cwd}  ${process.exe}`);
  check("a browser really was running before the parent was taken away", during.length > 0);
  const before = ours(appeared()).length;
  console.log(`\n--- taking the parent away (${mode}) ---`);
  if (mode === "stdin") child.stdin.end();
  else if (mode === "signal") child.kill("SIGTERM");
  else child.kill("SIGKILL");
  const exited = await Promise.race([
    new Promise((resolve) => child.on("exit", () => resolve(true))),
    sleep(30_000).then(() => false),
  ]);
  check(`the MCP server exited after ${mode}`, exited === true, exited ? "" : "still alive after 30s");
  await sleep(4000);
  const survivors = ours(appeared());
  console.log(`   browser processes left behind: ${survivors.length}` + (before ? ` (was ${before})` : ""));
  for (const process of survivors) console.log(`     pid ${process.pid}  cwd=${process.cwd}  ${process.exe}`);
  check("no browser process is left behind", survivors.length === 0, survivors.map((process) => process.pid).join(", "));
} catch (error) {
  failures.push(String(error?.stack ?? error));
  console.error(`❌ probe failed: ${error?.stack ?? error}`);
} finally {
  await cleanup();
}
console.log(failures.length === 0 ? `\nPASS  ${mode}: the parent gone, no browser left` : `\nFAIL  ${failures.join(" · ")}`);
process.exit(failures.length === 0 ? 0 : 1);
