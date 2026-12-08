#!/usr/bin/env node
import { readFileSync } from "node:fs";
const argv = process.argv.slice(2);
const expectArg = argv.find((argument) => argument.startsWith("--expect="));
const expect = expectArg ? Number(expectArg.slice("--expect=".length)) : 404;
const rootArg = argv.find((argument) => argument.startsWith("--root="));
const paths = argv.filter((argument) => !argument.startsWith("--"));
if (!Number.isInteger(expect) || expect < 100 || expect > 599) {
  console.error(`❌ --expect=${expectArg?.slice("--expect=".length)} is not an HTTP status`);
  process.exit(1);
}
if (paths.length === 0) {
  console.error("❌ no object paths given.\n   usage: node scripts/check_removed_samples.mjs <prefix>/<key> [...] [--expect=404]");
  process.exit(1);
}
const root =
  rootArg?.slice("--root=".length) ??
  (() => {
    try {
      const line = readFileSync(".env.local", "utf8").split("\n").find((l) => l.startsWith("VITE_SAMPLE_ROOT="));
      return line ? line.slice("VITE_SAMPLE_ROOT=".length).trim() : "";
    } catch {
      return "";
    }
  })();
if (!root) {
  console.error("no mirror root: pass --root=https://… or set VITE_SAMPLE_ROOT in .env.local");
  process.exit(2);
}
const base = root.replace(/\/$/, "");
function assertSafePath(objectPath) {
  if (objectPath.startsWith("/")) return `"${objectPath}" starts with "/" — pass a path relative to the mirror root`;
  if (objectPath.includes("..")) return `"${objectPath}" contains ".." — refusing`;
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(objectPath)) return `"${objectPath}" is a URL, not an object path`;
  if (objectPath.split("/").filter((segment) => segment !== "").length < 2) return `"${objectPath}" is not <prefix>/<key>`;
  return null;
}
let failures = 0;
for (const objectPath of paths) {
  const problem = assertSafePath(objectPath);
  if (problem) {
    console.error(`  ❌ ${problem}`);
    failures += 1;
    continue;
  }
  const url = `${base}/${objectPath}`;
  try {
    const response = await fetch(url, { method: "HEAD" });
    const length = response.headers.get("content-length") ?? "—";
    const ok = response.status === expect;
    if (!ok) failures += 1;
    console.log(`  ${ok ? "✅" : "❌"} expected ${expect}, got ${response.status} · ${length} bytes · ${url}`);
  } catch (error) {
    failures += 1;
    console.log(`  ❌ expected ${expect}, the request failed · ${url} · ${error instanceof Error ? error.message : String(error)}`);
  }
}
if (failures > 0) {
  console.error(`❌ ${failures} of ${paths.length} path(s) did not answer ${expect}`);
  process.exit(1);
}
console.log(`✅ all ${paths.length} path(s) answered ${expect}`);
