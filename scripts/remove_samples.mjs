#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
const MANIFEST = path.join(process.cwd(), "public", "samples", "manifest.json");
const REMOTE_ROOT = ":s3:groove";
const MAX_PREFIX_LENGTH = 64;
const argv = process.argv.slice(2);
const doApply = argv.includes("--apply");
const allowShipped = argv.includes("--allow-shipped");
const prefixes = argv.filter((argument) => !argument.startsWith("--"));
class ScriptError extends Error {}
const fail = (rendered) => {
  throw new ScriptError(rendered);
};
const MB = 1024 ** 2;
const fmt = (bytes) => (bytes >= 1024 ** 3 ? `${(bytes / 1024 ** 3).toFixed(2)} GB` : `${(bytes / MB).toFixed(1)} MB`);
function assertSafePrefix(prefix) {
  if (prefix === "") fail("❌ an empty prefix is not a library — refusing");
  if (prefix.length > MAX_PREFIX_LENGTH) fail(`❌ "${prefix}" is longer than ${MAX_PREFIX_LENGTH} characters — refusing`);
  if (prefix.includes("/")) fail(`❌ "${prefix}" contains "/" — pass the library's own directory name, not a path`);
  if (prefix === "." || prefix === "..") fail(`❌ "${prefix}" is a directory reference, not a library — refusing`);
  const forbidden = ["*", "?", "[", "]", "{", "}", "~", "\\", '"', "'", "\n", "\r", "\t", " ", "$"];
  const found = forbidden.filter((character) => prefix.includes(character));
  if (found.length > 0) fail(`❌ "${prefix}" contains ${found.map((c) => JSON.stringify(c)).join(", ")} — a prefix is a name, not a pattern — refusing`);
  if (!/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(prefix)) fail(`❌ "${prefix}" is not a plain library directory name (letters, digits, dot, underscore, hyphen) — refusing`);
}
function checkArguments() {
  if (prefixes.length === 0) {
    fail("❌ no library prefix given.\n   usage: node scripts/remove_samples.mjs <library-prefix> [...] [--apply]");
  }
  for (const prefix of prefixes) assertSafePrefix(prefix);
  if (new Set(prefixes).size !== prefixes.length) fail("❌ the same prefix was given twice — refusing");
  const manifest = JSON.parse(fs.readFileSync(MANIFEST, "utf8"));
  const shipped = new Map((manifest.entries ?? []).map((entry) => [entry.prefix ?? entry.id, entry.id]));
  const stillShipped = prefixes.filter((prefix) => shipped.has(prefix));
  if (stillShipped.length > 0 && !allowShipped) {
    fail(
      `❌ ${stillShipped.map((p) => `"${p}" (${shipped.get(p)})`).join(", ")} ${stillShipped.length === 1 ? "is" : "are"} still in public/samples/manifest.json.\n` +
        "   Remove the entry from the manifest first, or pass --allow-shipped if the two are changing together.",
    );
  }
}
function r2Config() {
  const env = path.join(process.cwd(), ".env.local");
  const values = new Map();
  if (fs.existsSync(env)) {
    for (const line of fs.readFileSync(env, "utf8").split("\n")) {
      const match = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/);
      if (match) values.set(match[1], match[2].replace(/^"|"$/g, ""));
    }
  }
  const account = process.env.R2_ACCOUNT_ID ?? values.get("R2_ACCOUNT_ID");
  const keyId = process.env.R2_ACCESS_KEY_ID ?? values.get("R2_ACCESS_KEY_ID");
  const secret = process.env.R2_SECRET_ACCESS_KEY ?? values.get("R2_SECRET_ACCESS_KEY");
  if (!account || !keyId || !secret) {
    fail("❌ R2_ACCOUNT_ID / R2_ACCESS_KEY_ID / R2_SECRET_ACCESS_KEY are not all present (checked the environment and .env.local)");
  }
  return ["--s3-provider", "Cloudflare", "--s3-access-key-id", keyId, "--s3-secret-access-key", secret, "--s3-endpoint", `https://${account}.r2.cloudflarestorage.com`];
}
let CREDENTIALS = [];
function sizeOf(prefix) {
  const remote = `${REMOTE_ROOT}/${prefix}/`;
  try {
    const out = execFileSync("rclone", ["size", remote, "--json", ...CREDENTIALS], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });
    const parsed = JSON.parse(out);
    return { count: parsed.count ?? 0, bytes: parsed.bytes ?? 0 };
  } catch (error) {
    fail(`❌ could not read ${remote} (${error instanceof Error ? error.message : error})`);
  }
}
function keysOf(prefix) {
  const remote = `${REMOTE_ROOT}/${prefix}/`;
  const out = execFileSync("rclone", ["lsf", remote, "--recursive", "--files-only", ...CREDENTIALS], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });
  return out.split("\n").filter((line) => line !== "");
}
let failed = false;
try {
  checkArguments();
  CREDENTIALS = r2Config();
  console.log(`${doApply ? "REMOVING" : "DRY RUN"} · ${prefixes.length} prefix(es) from ${REMOTE_ROOT}/`);
  let totalCount = 0;
  let totalBytes = 0;
  const measured = [];
  for (const prefix of prefixes) {
    const { count, bytes } = sizeOf(prefix);
    const sample = count > 0 ? keysOf(prefix).slice(0, 3) : [];
    measured.push({ prefix, count, bytes });
    totalCount += count;
    totalBytes += bytes;
    console.log(`  ${prefix}/  →  ${count} key(s), ${bytes} bytes (${fmt(bytes)})`);
    for (const key of sample) console.log(`      · ${key}`);
    if (count > 3) console.log(`      · … and ${count - 3} more`);
  }
  console.log(`  total: ${totalCount} key(s), ${totalBytes} bytes (${fmt(totalBytes)})`);
  const empty = measured.filter((entry) => entry.count === 0).map((entry) => entry.prefix);
  if (empty.length > 0) {
    const rendered = empty.map((prefix) => `"${prefix}"`).join(", ");
    if (doApply) fail(`❌ ${rendered} read 0 key(s) in the bucket — nothing to delete, so check the prefix before reading this as success`);
    console.log(`  ⚠️ ${rendered} read 0 key(s) — already empty, or the prefix is not what the bucket stores`);
  }
  if (!doApply) {
    console.log("  (dry run — nothing was deleted; pass --apply to delete exactly the keys above)");
    process.exitCode = 0;
  } else {
    for (const { prefix, count } of measured) {
      const remote = `${REMOTE_ROOT}/${prefix}/`;
      console.log(`  deleting ${remote} (${count} key(s)) …`);
      execFileSync("rclone", ["delete", remote, "--rmdirs", "--stats-one-line", ...CREDENTIALS], { stdio: "inherit" });
      const after = sizeOf(prefix);
      if (after.count !== 0 || after.bytes !== 0) {
        fail(`  ❌ ${remote} still holds ${after.count} key(s) / ${after.bytes} bytes after the delete — not reporting success`);
      }
      console.log(`  ✅ ${remote} now reads 0 key(s), 0 bytes`);
    }
    console.log(`✅ removed ${totalCount} key(s), ${totalBytes} bytes (${fmt(totalBytes)}) across ${prefixes.length} prefix(es)`);
    console.log("   Now verify from the public side: curl -sI <root>/<prefix>/<key> must answer 404.");
  }
} catch (error) {
  failed = true;
  process.exitCode = 1;
  if (error instanceof ScriptError) console.error(error.message);
  else console.error(`❌ ${error instanceof Error ? error.message : String(error)}`);
}
if (failed) console.error("   nothing else was touched — the script deletes one directory per prefix and stops at the first refusal");
