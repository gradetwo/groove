#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { programsFrom } from "./lib/programs.mjs";
import { describeScratch, flagValue, formatBytes, freeSpaceWarning, makeScratchDir, ramBackedWarning, removeScratchDir, scratchRootFrom } from "./lib/scratch.mjs";
import { formatViolations, scanSfzFiles } from "./lib/sfz_content_gate.mjs";
const MANIFEST = path.join(process.cwd(), "public", "samples", "manifest.json");
const argv = process.argv.slice(2);
const scratchExplicit = flagValue(argv, "scratch");
const entryId = argv.find((a) => !a.startsWith("--") && a !== scratchExplicit);
const doUpload = argv.includes("--upload");
const doMeasure = argv.includes("--measure");
const doDryRun = argv.includes("--dry-run");
const keepScratch = argv.includes("--keep-scratch") || process.env.GROOVE_KEEP_SCRATCH === "1";
const scratch = scratchRootFrom({ argv, env: process.env });
const GB = 1024 ** 3;
const MB = 1024 ** 2;
const fmt = (b) => (b >= GB ? `${(b / GB).toFixed(2)} GB` : `${(b / MB).toFixed(1)} MB`);
class ScriptError extends Error {}
const fail = (rendered) => {
  throw new ScriptError(rendered);
};
const manifest = JSON.parse(fs.readFileSync(MANIFEST, "utf8"));
const entry = (manifest.entries ?? []).find((e) => e.id === entryId);
if (!entry) {
  console.error(`❌ no entry "${entryId}" — the manifest holds: ${(manifest.entries ?? []).map((e) => e.id).join(", ")}`);
  process.exit(1);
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
    console.error("❌ R2_ACCOUNT_ID / R2_ACCESS_KEY_ID / R2_SECRET_ACCESS_KEY are not all present (checked the environment and .env.local)");
    process.exit(1);
  }
  return ["--s3-provider", "Cloudflare", "--s3-access-key-id", keyId, "--s3-secret-access-key", secret, "--s3-endpoint", `https://${account}.r2.cloudflarestorage.com`];
}
function storedBytes() {
  try {
    const out = execFileSync("rclone", ["size", ":s3:groove", "--json", ...r2Config()], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });
    return JSON.parse(out).bytes ?? 0;
  } catch (error) {
    console.error(`❌ could not read the bucket size (${error instanceof Error ? error.message : error})`);
    console.error("   A budget check that assumes an empty bucket approves anything, so this stops here.");
    process.exit(1);
  }
}
const planned = entry.archive ? entry.archive.bytes : (entry.files ?? []).reduce((sum, f) => sum + (f.bytes ?? 0), 0);
const stored = (doMeasure && !doUpload) || doDryRun ? 0 : storedBytes();
const ceiling = 12 * GB;
console.log(`${entryId} @ ${entry.pin ?? "?"}`);
console.log(`  planned ${fmt(planned)} · stored ${fmt(stored)} · ceiling ${fmt(ceiling)} → ${fmt(stored + planned)} of ${fmt(ceiling)}`);
if (stored + planned >= ceiling) {
  console.error("  ❌ over the ceiling — nothing will be uploaded");
  process.exit(1);
}
if (!entry.archive && (entry.files ?? []).length === 0) {
  console.error("  ❌ the entry lists no files — run scripts/build_sample_manifest.mjs first");
  process.exit(1);
}
if (!doUpload && !doMeasure && !doDryRun) {
  console.log(`  ${(entry.files ?? []).length} files, ${entry.sfz ?? "no sfz declared"}`);
  console.log("  (report only — pass --measure to clone and measure without credentials, --upload to also copy)");
  console.log(`  (scratch would be ${scratch.root} — ${scratch.detail}; pass --dry-run to create and remove it now)`);
  process.exit(0);
}
let workdir = null;
let failed = false;
try {
  workdir = makeScratchDir(scratch.root, `groove-mirror-${entryId}-`);
  const facts = describeScratch(scratch.root);
  console.log(`  scratch  : ${workdir}`);
  console.log(`             ${scratch.detail} → ${facts.mountPoint} (${facts.fsType ?? "unknown fs"}) · ${formatBytes(facts.freeBytes)} free`);
  const onRam = ramBackedWarning(facts);
  if (onRam) console.error(onRam);
  const noRoom = freeSpaceWarning(facts, planned);
  if (noRoom) console.error(noRoom);
  if (doDryRun) {
    console.log("  --dry-run: the scratch root was resolved and created; nothing was fetched, measured, written or copied");
  } else {
    if (entry.archive) {
      const zipPath = path.join(workdir, entry.archive.asset);
      console.log(`  downloading ${entry.archive.asset} (${fmt(entry.archive.bytes)})`);
      execFileSync("curl", ["-fsSL", "-o", zipPath, entry.archive.url], { stdio: "inherit" });
      const actual = fs.statSync(zipPath).size;
      if (actual !== entry.archive.bytes) {
        fail(`  ❌ ${entry.archive.asset} is ${actual} bytes, the manifest says ${entry.archive.bytes} — refusing to unpack`);
      }
      execFileSync("unzip", ["-q", "-o", zipPath, "-d", workdir], { stdio: "inherit" });
      fs.rmSync(zipPath, { force: true });
      const found = [];
      const walk = (dir) => {
        for (const dirent of fs.readdirSync(dir, { withFileTypes: true })) {
          const full = path.join(dir, dirent.name);
          if (dirent.isDirectory()) walk(full);
          // ⭐ The same rule the manifest builder uses: repository metadata is not part of the instrument, so it is neither described nor uploaded.
          else if (!dirent.name.startsWith(".")) found.push({ path: path.relative(workdir, full), bytes: fs.statSync(full).size });
        }
      };
      walk(workdir);
      entry.files = found;
      const sfzFiles = found.filter((f) => f.path.endsWith(".sfz"));
      const programs = programsFrom(sfzFiles.map((file) => file.path));
      entry.instruments = programs.length > 1 ? programs : undefined;
      const pick = sfzFiles.find((f) => !f.path.includes("/")) ?? [...sfzFiles].sort((a, b) => a.path.length - b.path.length)[0];
      entry.sfz = programs[0]?.sfz ?? (pick ? pick.path : "");
      console.log(`  unpacked ${found.length} file(s) · ${sfzFiles.length} sfz · ${programs.length} instrument(s) · entry: ${entry.sfz || "✗ none found"}`);
      if (!entry.sfz) {
        fail("  ❌ no .sfz anywhere in the archive — this library cannot be played without mappings");
      }
      /**
       * ⚠️ `needs` is **not** written here. It is the list of opcodes the library actually uses, which means parsing its SFZ with the project's own parser — and that is TypeScript, while this is a script. Leaving it for a step that can
       * import the parser is better than deriving it with a regex here and calling that a declaration.
       */
    } else {
      console.log(`  fetching ${entry.repo} @ ${entry.pin} → ${workdir}`);
      execFileSync("git", ["init", "--quiet", workdir], { stdio: "inherit" });
      execFileSync("git", ["-C", workdir, "remote", "add", "origin", `https://github.com/${entry.repo}.git`], { stdio: "inherit" });
      const sparse = (entry.paths ?? []).filter((prefix) => typeof prefix === "string" && prefix !== "");
      let narrowed = false;
      if (sparse.length > 0) {
        try {
          execFileSync("git", ["-C", workdir, "sparse-checkout", "set", "--no-cone", ...sparse], { stdio: "inherit" });
          execFileSync("git", ["-C", workdir, "fetch", "--filter=blob:none", "--quiet", "origin"], { stdio: "inherit" });
          execFileSync("git", ["-C", workdir, "checkout", "--quiet", entry.pin], { stdio: "inherit" });
          narrowed = true;
          console.log(`  fetched only: ${sparse.join(", ")}`);
        } catch {
          console.log("  (the narrowed fetch did not work here; falling back to the whole tree)");
          execFileSync("git", ["-C", workdir, "sparse-checkout", "disable"], { stdio: "inherit" });
        }
      }
      if (!narrowed) {
        execFileSync("git", ["-C", workdir, "fetch", "--filter=blob:none", "--quiet", "origin"], { stdio: "inherit" });
        execFileSync("git", ["-C", workdir, "checkout", "--quiet", entry.pin], { stdio: "inherit" });
      }
    }
    const gate = scanSfzFiles(workdir, (entry.files ?? []).map((file) => file.path));
    if (gate.missing.length > 0) {
      console.error(`  ⚠️ content gate: ${gate.missing.length} listed text file(s) are not in the tree (${gate.missing.slice(0, 5).join(", ")}${gate.missing.length > 5 ? ", …" : ""}) — the manifest and the checkout disagree`);
    }
    if (gate.violations.length > 0) {
      fail(`  ❌ SFZ content gate — ${gate.violations.length} violation(s) in ${gate.scanned} scanned text file(s); nothing was measured, written or copied:\n${formatViolations(gate.violations)}`);
    }
    console.log(`  content gate: ${gate.scanned} text file(s) scanned, no loop_mode/tune violations`);
    let measured = 0;
    let hashed = 0;
    let longest = 0;
    for (const file of entry.files ?? []) {
      try {
        file.sha256 = createHash("sha256").update(fs.readFileSync(path.join(workdir, file.path))).digest("hex");
        hashed += 1;
      } catch {
        // A file that cannot be read is reported by its absence from the count, not by an invented hash.
      }
      if (!/\.(wav|flac|aiff|aif|ogg|mp3)$/i.test(file.path)) continue;
      try {
        const seconds = Number(execFileSync("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", path.join(workdir, file.path)], { encoding: "utf8" }).trim());
        if (Number.isFinite(seconds)) {
          file.durationSeconds = seconds;
          measured += 1;
          longest = Math.max(longest, seconds);
        }
      } catch {
        // A file ffprobe cannot read is reported by its absence from the count, not by a fabricated duration.
      }
    }
    entry.durationSeconds = longest;
    entry.mirroredAt = new Date().toISOString().slice(0, 10);
    fs.writeFileSync(MANIFEST, JSON.stringify(manifest, null, 2) + "\n");
    console.log(`  measured ${measured} file(s) · hashed ${hashed} · longest ${longest.toFixed(6)} s · manifest updated`);
    if (!doUpload) {
      console.log("  (measured only — nothing was copied; pass --upload, with credentials, to copy the bytes)");
    } else {
      const listFile = path.join(workdir, ".upload-files.txt");
      fs.writeFileSync(listFile, (entry.files ?? []).map((f) => f.path).join("\n") + "\n");
      execFileSync("rclone", ["copy", workdir, `:s3:groove/${entry.prefix}/`, "--files-from", listFile, "--transfers", "8", "--checkers", "16", "--stats-one-line", ...r2Config()], { stdio: "inherit" });
      fs.rmSync(listFile, { force: true });
      console.log(`✅ copied to :s3:groove/${entry.prefix}/ — now run scripts/check_mirror_reachability.mjs`);
    }
  }
} catch (error) {
  failed = true;
  process.exitCode = 1;
  if (error instanceof ScriptError) console.error(error.message);
  else console.error(`❌ ${error instanceof Error ? error.message : String(error)}`);
  if (workdir !== null) {
    console.error(`   the scratch directory at the moment of failure was ${workdir}`);
    console.error("   that tree can be GB-scale — remember to delete it if it is kept");
  }
} finally {
  if (workdir !== null) {
    if (keepScratch) {
      console.error(`⚠️  --keep-scratch: left ${workdir} in place — it can be GB-scale, delete it by hand when done`);
    } else {
      const removal = removeScratchDir(workdir);
      if (!removal.ok) {
        console.error(`⚠️  could not remove the scratch directory: ${removal.error}`);
        console.error(`   it is still at ${workdir} — this can be GB-scale, delete it by hand: rm -rf ${workdir}`);
      } else if (!failed) {
        console.log(`  scratch removed: ${workdir}`);
      }
    }
  }
}
