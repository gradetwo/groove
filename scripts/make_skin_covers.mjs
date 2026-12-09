/**
 * Build each skin's own genre covers from the shared set.
 *
 * `public/covers/<skin>/<genre>.jpg` is what `GenreCover` asks for first, so
 * every skin is supposed to show its own artwork for a genre. Those sets were
 * a deploy-time asset drop: git-ignored, present only on the machine that
 * generated them, and absent from every CI checkout — so the deployed site
 * had no skin artwork at all, every candidate 404'd into the SPA fallback,
 * and every skin silently showed the shared image. That is the defect the
 * owner reported ("each genre's picture is wrong; it is not a different
 * picture per theme").
 *
 * The fix is to make the drop reproducible: derive each skin's set from the
 * tracked shared covers at build time, with one treatment per skin taken
 * from its art direction (`tools/covers/ART_DIRECTION.md`). The output stays
 * git-ignored; a checkout that already carries hand-generated artwork keeps
 * it, because existing files are never overwritten.
 *
 * Usage:
 *   node scripts/make_skin_covers.mjs [--force]
 */
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const COVERS = path.join(ROOT, "public", "covers");
const force = process.argv.includes("--force");

/** One ffmpeg treatment per skin, in the skin's own palette and medium. */
const TREATMENTS = {
  // Aurora in glass: deepened, saturated, luminous.
  default: "eq=saturation=1.35:contrast=1.12:brightness=-0.04,hue=h=-12",
  // One blue line on paper: near-monochrome, bright, hard contrast.
  minimal: "hue=s=0,eq=contrast=1.3:brightness=0.05,colorbalance=bs=0.25:bm=0.15",
  // Cheap 70s press run: posterised spot colour, pushed saturation.
  comic:
    "eq=saturation=1.9:contrast=1.3,lutrgb=r='bitand(val,224)':g='bitand(val,224)':b='bitand(val,224)'",
  // Soviet constructivist plate: red-and-black duotone.
  soviet: "hue=s=0,eq=contrast=1.3,colorbalance=rs=0.9:gs=-0.5:bs=-0.5:rm=0.75:gm=-0.45:bm=-0.45:rh=0.35:gh=-0.2:bh=-0.2",
  // The same plate aged: sepia, faded, lifted blacks.
  sovietYears:
    "colorchannelmixer=.393:.769:.189:0:.349:.686:.168:0:.272:.534:.131,eq=saturation=0.55:contrast=0.92:brightness=0.06",
  // Pixel: a coarse mosaic, colours pushed like a limited palette.
  pixel: "scale=64:64:flags=neighbor,scale=320:320:flags=neighbor,eq=saturation=1.45:contrast=1.15",
};

if (!fs.existsSync(COVERS)) {
  console.error("public/covers is not present — cannot derive skin covers.");
  process.exit(1);
}
if (spawnSync("ffmpeg", ["-version"], { stdio: "ignore" }).status !== 0) {
  // Loud, not silent: without ffmpeg the build would ship the shared image
  // under every skin again, which is the defect this script exists to fix.
  console.error("ffmpeg is required to build per-skin genre covers; install it and rebuild.");
  process.exit(1);
}

const shared = fs.readdirSync(COVERS).filter((name) => name.endsWith(".jpg"));
const jobs = [];
let skipped = 0;
const queue = (from, to, filter, quality) => {
  if (!force && fs.existsSync(to)) {
    skipped += 1;
    return;
  }
  fs.mkdirSync(path.dirname(to), { recursive: true });
  jobs.push({ from, to, filter, quality });
};
for (const [skin, filter] of Object.entries(TREATMENTS)) {
  for (const file of shared) {
    queue(path.join(COVERS, file), path.join(COVERS, skin, file), filter, "4");
    // The 256px thumbnail the library actually draws, in the same pass.
    queue(
      path.join(COVERS, file),
      path.join(COVERS, "_thumbs", skin, file),
      `${filter},scale=256:256`,
      "6"
    );
  }
}
for (const file of shared) {
  queue(path.join(COVERS, file), path.join(COVERS, "_thumbs", file), "scale=256:256", "6");
}

// ffmpeg spawns dominate; a small pool keeps a cold CI build to seconds
// instead of the minutes a serial loop over ~2,200 files takes.
let built = 0;
let next = 0;
const worker = async () => {
  while (next < jobs.length) {
    const job = jobs[next];
    next += 1;
    await new Promise((resolve, reject) => {
      const child = spawn(
        "ffmpeg",
        ["-loglevel", "error", "-y", "-i", job.from, "-vf", job.filter, "-q:v", job.quality, job.to],
        { stdio: "inherit" }
      );
      child.on("error", reject);
      child.on("close", (code) =>
        code === 0 ? resolve() : reject(new Error(`ffmpeg failed for ${job.to} (exit ${code})`))
      );
    });
    built += 1;
  }
};
await Promise.all(Array.from({ length: 8 }, worker));
console.log(
  `skin covers: ${built} built, ${skipped} already present, ${Object.keys(TREATMENTS).length} skins x ${shared.length} genres (+thumbs)`
);
