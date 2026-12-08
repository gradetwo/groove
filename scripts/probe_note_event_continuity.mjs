import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const args = process.argv.slice(2);
const value = (name, fallback) => {
  const hit = args.find((a) => a.startsWith(`--${name}=`));
  return hit ? hit.slice(name.length + 3) : fallback;
};
const genre = value("genre", "uk-garage");
const bars = value("bars", "2");
const stem = value("stem", "lead");
const wav = path.join(os.tmpdir(), `continuity-${genre}-${stem}.wav`);
const render = spawnSync(
  process.execPath,
  [
    path.join(ROOT, "scripts", "render_genre_wav.mjs"),
    `--genre=${genre}`,
    `--bars=${bars}`,
    `--stem=${stem}`,
    `--solo=${stem}`,
    `--out=${wav}`,
  ],
  { cwd: ROOT, stdio: ["ignore", "pipe", "inherit"], encoding: "utf8" }
);
if (render.status !== 0 || !fs.existsSync(wav)) {
  console.error(`❌ could not render ${genre}/${stem}:\n${(render.stdout ?? "").slice(-600)}`);
  process.exit(1);
}
const probe = spawnSync(
  process.execPath,
  [path.join(ROOT, "scripts", "probe_click_envelope.mjs"), "--window=0.2", "--highpass=6000", wav],
  { cwd: ROOT, stdio: ["ignore", "pipe", "inherit"], encoding: "utf8" }
);
const output = probe.stdout ?? "";
const clean = /none beyond the sound's own texture/.test(output);
if (probe.status !== 0 || !clean) {
  console.error(`❌ ${genre}/${stem}: the note events leave a step in the render.`);
  console.error(output.split("\n").slice(-4).join("\n"));
  console.error(
    "\n   A block that a timed event splits must be assembled per chunk: `gs_process(n)` writes its `n` samples from\n" +
      "   index 0, so a single `block`-wide copy after the split loop puts the last chunk at the start of the block."
  );
  process.exit(1);
}
console.log(`✅ ${genre}/${stem}: no step at the note events`);
