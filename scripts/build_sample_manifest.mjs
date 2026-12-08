import fs from "node:fs";
import { programsFrom } from "./lib/programs.mjs";
import path from "node:path";
const MANIFEST = path.join(process.cwd(), "public", "samples", "manifest.json");
const argv = process.argv.slice(2);
const entryId = argv.find((a) => !a.startsWith("--"));
const write = argv.includes("--write");
const manifest = JSON.parse(fs.readFileSync(MANIFEST, "utf8"));
const entry = (manifest.entries ?? []).find((candidate) => candidate.id === entryId);
if (!entry) {
  console.error(`❌ no entry "${entryId}" — the manifest holds: ${(manifest.entries ?? []).map((e) => e.id).join(", ")}`);
  process.exit(1);
}
if (!entry.repo || !entry.pin) {
  console.error(`❌ ${entryId} has no repo/pin, so there is nothing to enumerate`);
  process.exit(1);
}
const url = `https://api.github.com/repos/${entry.repo}/git/trees/${entry.pin}?recursive=1`;
const response = await fetch(url, { headers: { accept: "application/vnd.github+json", "user-agent": "groove-manifest-builder" } });
if (!response.ok) {
  console.error(`❌ ${url} → ${response.status} ${response.statusText}`);
  process.exit(1);
}
const tree = await response.json();
if (tree.truncated) {
  console.error(`❌ the tree for ${entryId} is truncated by the API — this entry needs a paged enumeration before it can be trusted`);
  process.exit(1);
}
const isInstrumentFile = (path) => !path.split("/").some((segment) => segment.startsWith("."));
const wanted = (entry.paths ?? []).filter((prefix) => typeof prefix === "string" && prefix !== "");
const included = (path) => wanted.length === 0 || wanted.some((prefix) => path === prefix || path.startsWith(`${prefix.replace(/\/$/, "")}/`));
const blobs = (tree.tree ?? []).filter((node) => node.type === "blob" && isInstrumentFile(node.path) && included(node.path));
const sfzFiles = blobs.filter((node) => node.path.endsWith(".sfz"));
const audio = blobs.filter((node) => /\.(wav|flac|aiff|aif|ogg|mp3)$/i.test(node.path));
const bytes = blobs.reduce((sum, node) => sum + (node.size ?? 0), 0);
console.log(`${entryId} @ ${entry.pin}`);
console.log(`  files ${blobs.length} · bytes ${bytes} (${(bytes / 1024 / 1024).toFixed(1)} MB) · .sfz ${sfzFiles.length} · audio ${audio.length}`);
console.log(`  declared sfz: ${entry.sfz ?? "✗ none"}`);
const declaredPresent = entry.sfz ? blobs.some((node) => node.path === entry.sfz) : false;
if (wanted.length > 0) console.log(`  limited to: ${wanted.join(", ")}`);
if (entry.sfz && !declaredPresent) {
  const candidates = sfzFiles.slice(0, 5).map((node) => node.path);
  console.error(`  ⚠️ the declared sfz is not in the tree; candidates: ${candidates.join(", ") || "none"}`);
} else if (entry.sfz) {
  console.log(`  ✅ the declared sfz is present in the tree`);
} else if (sfzFiles.length === 0) {
  console.error(`  ❌ no .sfz anywhere in the tree — this library cannot be played without mappings, whatever its size`);
}
if (!write) {
  console.log("\n(report only — pass --write to record the enumeration)");
  process.exit(0);
}
entry.files = blobs.map((node) => ({ path: node.path, bytes: node.size ?? 0 }));
const declaredNames = new Map((entry.instruments ?? []).map((program) => [program.sfz, program.name]));
const programs = programsFrom(sfzFiles.map((node) => node.path)).map((program) => ({ ...program, name: declaredNames.get(program.sfz) ?? program.name }));
if (programs.length > 1) {
  entry.instruments = programs;
  entry.sfz = programs[0].sfz;
  console.log(`  instruments ${programs.length} (from ${sfzFiles.length} sfz)`);
} else {
  entry.instruments = undefined;
  if (programs.length === 1) entry.sfz = programs[0].sfz;
}
entry.enumeratedAt = new Date().toISOString().slice(0, 10);
fs.writeFileSync(MANIFEST, JSON.stringify(manifest, null, 2) + "\n");
console.log(`✅ wrote ${entry.files.length} files into ${entryId} (duration and hashes still to be measured)`);
