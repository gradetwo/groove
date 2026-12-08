import fs from "node:fs";
import path from "node:path";
import { resolveSampleCacheDirectory, resolveSampleCacheBytes, readUsage } from "../mcp/render/sampleCache.ts";
const argv = process.argv.slice(2);
const has = (flag) => argv.includes(flag);
const valueOf = (flag) => {
  const index = argv.indexOf(flag);
  return index >= 0 ? argv[index + 1] : undefined;
};
const directoryOverride = valueOf("--dir");
if (directoryOverride) process.env.GROOVE_SAMPLE_CACHE = path.resolve(directoryOverride);
const directory = resolveSampleCacheDirectory();
const limit = resolveSampleCacheBytes();
if (directory === null) {
  console.log("sample cache: OFF (`GROOVE_SAMPLE_CACHE` disables it for this process)");
  process.exit(0);
}
if (has("--clear")) {
  let removed = 0;
  let bytes = 0;
  for (const name of fs.readdirSync(directory)) {
    if (!name.endsWith(".bin")) continue;
    const file = path.join(directory, name);
    try {
      bytes += fs.statSync(file).size;
      fs.rmSync(file);
      removed += 1;
    } catch {
      /* leave what cannot be removed */
    }
  }
  console.log(`✅ cleared ${removed} entr${removed === 1 ? "y" : "ies"} (${(bytes / 1024 / 1024).toFixed(1)} MB) from ${directory}`);
  process.exit(0);
}
const usage = readUsage(directory);
console.log(`sample cache : ${directory}`);
console.log(`entries      : ${usage.entries}`);
console.log(`bytes        : ${usage.bytes} (${(usage.bytes / 1024 / 1024).toFixed(1)} MB)`);
console.log(`limit        : ${limit === null ? "none" : `${limit} (${(limit / 1024 / 1024).toFixed(0)} MB)`}`);
console.log(`over limit   : ${limit !== null && limit > 0 && usage.bytes > limit ? "yes — the next download sweeps" : "no"}`);
