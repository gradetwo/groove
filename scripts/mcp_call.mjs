#!/usr/bin/env node
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
const argv = process.argv.slice(2);
const SERVER = path.join(process.cwd(), "dist-mcp", "groove-mcp.mjs");
if (!fs.existsSync(SERVER)) {
  console.error(`❌ ${SERVER} does not exist — run: npm run build:mcp`);
  process.exit(2);
}
const outIndex = argv.indexOf("--out");
const outFile = outIndex >= 0 ? argv[outIndex + 1] : undefined;
const scriptIndex = argv.indexOf("--script");
const scriptFile = scriptIndex >= 0 ? argv[scriptIndex + 1] : undefined;
const rawJson = argv.includes("--json");
const consumed = new Set([outIndex + 1, scriptIndex + 1].filter((index) => index > 0 && argv[index] !== undefined && !argv[index].startsWith("--")));
const positional = argv.filter((value, index) => !value.startsWith("--") && !consumed.has(index));
const [tool, argsText] = positional;
const outDir = process.env.GROOVE_MCP_OUT ?? fs.mkdtempSync(path.join(os.tmpdir(), "groove-mcp-call-"));
const child = spawn(process.execPath, [SERVER], { env: { ...process.env, GROOVE_MCP_OUT: outDir }, stdio: ["pipe", "pipe", "pipe"] });
let buffer = "";
const pending = new Map();
let nextId = 1;
child.stdout.on("data", (chunk) => {
  buffer += chunk.toString();
  let newline = buffer.indexOf("\n");
  while (newline >= 0) {
    const line = buffer.slice(0, newline).trim();
    buffer = buffer.slice(newline + 1);
    newline = buffer.indexOf("\n");
    if (!line) continue;
    let message;
    try {
      message = JSON.parse(line);
    } catch {
      continue;
    }
    const resolve = pending.get(message.id);
    if (resolve) {
      pending.delete(message.id);
      resolve(message);
    }
  }
});
child.stderr.on("data", (chunk) => process.stderr.write(`  [server] ${chunk}`));
const request = (method, params) =>
  new Promise((resolve, reject) => {
    const id = nextId++;
    const watchdog = setTimeout(() => {
      if (pending.has(id)) {
        pending.delete(id);
        reject(new Error(`${method} did not answer within 180s`));
      }
    }, 180_000);
    pending.set(id, (message) => {
      clearTimeout(watchdog);
      resolve(message);
    });
    child.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", id, method, params })}\n`);
  });
function payload(message) {
  const text = message?.result?.content?.[0]?.text;
  if (typeof text !== "string") return message?.result ?? message;
  try {
    return JSON.parse(text);
  } catch {
    return { raw: text };
  }
}
try {
  await request("initialize", { protocolVersion: "2024-11-05", capabilities: {}, clientInfo: { name: "mcp_call", version: "1" } });
  child.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized", params: {} })}\n`);
  if (scriptFile) {
    const steps = JSON.parse(fs.readFileSync(scriptFile, "utf8"));
    if (!Array.isArray(steps)) {
      console.error(`❌ ${scriptFile} must hold an array of { tool, args } steps`);
      process.exit(2);
    }
    let previous = undefined;
    const substitute = (value) => {
      if (typeof value === "string" && value.startsWith("$prev.")) {
        const path = value.slice("$prev.".length).split(".");
        return path.reduce((node, key) => (node === undefined || node === null ? undefined : node[key]), previous);
      }
      if (Array.isArray(value)) return value.map(substitute);
      if (value && typeof value === "object") {
        return Object.fromEntries(Object.entries(value).map(([key, inner]) => [key, substitute(inner)]));
      }
      return value;
    };
    for (const [index, step] of steps.entries()) {
      const stepReply = await request("tools/call", { name: step.tool, arguments: substitute(step.args ?? {}) });
      const stepResult = stepReply.error ? { error: stepReply.error } : payload(stepReply);
      previous = stepResult;
      console.log(`── ${index + 1}/${steps.length} ${step.tool}`);
      console.log(JSON.stringify(stepResult, null, 2));
    }
    process.exit(0);
  }
  if (tool === "--list" || tool === undefined) {
    const listed = await request("tools/list", {});
    const names = (listed.result?.tools ?? []).map((entry) => entry.name);
    console.log(names.join("\n"));
    process.exit(0);
  }
  let args = {};
  if (argsText) {
    try {
      args = JSON.parse(argsText);
    } catch (error) {
      console.error(`❌ the arguments are not JSON: ${error.message}`);
      process.exit(2);
    }
  }
  const reply = await request("tools/call", { name: tool, arguments: args });
  if (reply.error) {
    console.error(`❌ ${tool} failed: ${JSON.stringify(reply.error)}`);
    process.exit(1);
  }
  const result = payload(reply);
  const text = JSON.stringify(result, null, rawJson ? 0 : 2);
  if (outFile) {
    fs.writeFileSync(outFile, text);
    console.log(`wrote ${outFile} (${text.length} bytes) — output directory ${outDir}`);
  } else {
    console.log(text);
  }
} catch (error) {
  console.error(`❌ ${error.message}`);
  process.exit(1);
} finally {
  child.kill("SIGTERM");
}
