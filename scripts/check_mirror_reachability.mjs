import { readFileSync } from "node:fs";
const root =
  process.argv.find((arg) => arg.startsWith("--root="))?.slice("--root=".length) ??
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
const manifest = JSON.parse(readFileSync("public/samples/manifest.json", "utf8"));
const entry = manifest.entries.find((candidate) => candidate.sfz && !candidate.excludedReason);
if (!entry) {
  console.error("no shippable entry with an sfz in the manifest");
  process.exit(2);
}
const base = root.replace(/\/$/, "");
const prefix = entry.prefix ? `${entry.prefix.replace(/\/$/, "")}/` : "";
const smallest = [...entry.files].sort((a, b) => (a.bytes ?? 0) - (b.bytes ?? 0))[0];
const checks = [
  { label: "sfz", path: `${prefix}${entry.sfz}`, bytes: entry.files.find((file) => file.path === entry.sfz)?.bytes },
  { label: "smallest sample", path: `${prefix}${smallest.path}`, bytes: smallest.bytes },
];
async function checkOneInclude() {
  try {
    const program = await (await fetch(`${base}/${prefix}${entry.sfz}`)).text();
    const include = /^\s*#include\s+"([^"]+)"/m.exec(program)?.[1];
    if (!include) return { label: "one include", ok: true, note: "the entry program has no includes" };
    const directory = entry.sfz.includes("/") ? entry.sfz.slice(0, entry.sfz.lastIndexOf("/") + 1) : "";
    const response = await fetch(`${base}/${prefix}${directory}${include}`, { method: "HEAD" });
    return { label: "one include", ok: response.ok, note: `${response.status} · ${directory}${include}` };
  } catch (error) {
    return { label: "one include", ok: false, note: error instanceof Error ? error.message : String(error) };
  }
}
let failures = 0;
for (const check of checks) {
  const url = `${base}/${check.path}`;
  try {
    const response = await fetch(url, { method: "HEAD" });
    const length = Number(response.headers.get("content-length") ?? NaN);
    const sizeOk = check.bytes === undefined || length === check.bytes;
    if (response.ok && sizeOk) {
      console.log(`  ✅ ${check.label.padEnd(16)} ${response.status} · ${length} bytes · ${check.path}`);
    } else {
      failures += 1;
      console.log(`  ❌ ${check.label.padEnd(16)} ${response.status} · got ${length} bytes, manifest says ${check.bytes} · ${check.path}`);
    }
  } catch (error) {
    failures += 1;
    console.log(`  ❌ ${check.label.padEnd(16)} ${error instanceof Error ? error.message : String(error)} · ${url}`);
  }
}
const includeCheck = await checkOneInclude();
if (includeCheck.ok) console.log(`  ✅ ${includeCheck.label.padEnd(16)} ${includeCheck.note}`);
else {
  failures += 1;
  console.log(`  ❌ ${includeCheck.label.padEnd(16)} ${includeCheck.note}`);
}
const others = manifest.entries.filter((candidate) => candidate !== entry && candidate.sfz && candidate.prefix && (candidate.files ?? []).length > 0);
for (const other of others) {
  const otherPrefix = `${other.prefix.replace(/\/$/, "")}/`;
  const theirSmallest = [...other.files].sort((a, b) => (a.bytes ?? 0) - (b.bytes ?? 0))[0];
  const targets = [
    { label: `${other.id} sfz`, path: `${otherPrefix}${other.sfz}`, bytes: other.files.find((f) => f.path === other.sfz)?.bytes },
    { label: `${other.id} smallest`, path: `${otherPrefix}${theirSmallest.path}`, bytes: theirSmallest.bytes },
  ];
  for (const target of targets) {
    const url = `${base}/${target.path}`;
    try {
      const response = await fetch(url, { method: "HEAD" });
      const length = Number(response.headers.get("content-length") ?? NaN);
      const ok = response.status === 200 && (target.bytes === undefined || Number.isNaN(length) || length === target.bytes);
      if (!ok) failures += 1;
      const shown = Number.isNaN(length) ? "length not stated" : `${length} bytes`;
      console.log(`  ${ok ? "✅" : "❌"} ${target.label.padEnd(24)} ${response.status} · ${shown} · ${url}`);
    } catch (error) {
      failures += 1;
      console.log(`  ❌ ${target.label.padEnd(24)} ${error instanceof Error ? error.message : String(error)} · ${url}`);
    }
  }
}
console.log(failures === 0 ? `\n✅ the mirror serves what the manifest describes (${base}/${prefix})` : `\n❌ ${failures} of ${checks.length + 1} checks failed`);
process.exit(failures === 0 ? 0 : 1);
