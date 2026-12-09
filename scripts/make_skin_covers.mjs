/**
 * Build each skin's own genre covers from the shared set.
 *
 * `public/covers/<skin>/<genre>.jpg` is what `GenreCover` asks for first, so
 * every skin is supposed to show its own artwork for a genre. Those sets were
 * a deploy-time asset drop: git-ignored, present only on the machine that
 * generated them, and absent from every CI checkout — so the deployed site
 * had no skin artwork at all, every candidate fell through to the SPA
 * fallback, and every skin silently showed the shared image. That is the
 * defect the owner reported ("each genre's picture is wrong; it is not a
 * different picture per theme").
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
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const COVERS = path.join(ROOT, "public", "covers");
const force = process.argv.includes("--force");

const clamp = (value) => Math.max(0, Math.min(255, Math.round(value)));
const luma = (r, g, b) => 0.2126 * r + 0.7152 * g + 0.0722 * b;
const saturate = (r, g, b, amount) => {
  const grey = luma(r, g, b);
  return [grey + (r - grey) * amount, grey + (g - grey) * amount, grey + (b - grey) * amount];
};
const contrast = (value, amount, lift = 0) => (value - 128) * amount + 128 + lift;

/** One pixel treatment per skin, in the skin's own palette and medium. */
const TREATMENTS = {
  // Aurora in glass: deepened, saturated, luminous.
  default: (r, g, b) => saturate(r, g, b, 1.35).map((v) => contrast(v, 1.12, -10)),
  // One blue line on paper: near-monochrome, bright, hard contrast, blue ink.
  minimal: (r, g, b) => {
    const v = contrast(luma(r, g, b), 1.3, 13);
    return [v * 0.94, v * 0.97, v * 1.08];
  },
  // Cheap 70s press run: posterised spot colour, pushed saturation.
  comic: (r, g, b) =>
    saturate(r, g, b, 1.9).map((v) => Math.round(clamp(contrast(v, 1.3)) / 32) * 32),
  // Soviet constructivist plate: red-and-black duotone.
  soviet: (r, g, b) => {
    const v = contrast(luma(r, g, b), 1.3) / 255;
    return [v * 255, v * v * 90, v * v * 80];
  },
  // The same plate aged: sepia, faded, lifted blacks.
  sovietYears: (r, g, b) => [
    contrast(0.393 * r + 0.769 * g + 0.189 * b, 0.92, 15),
    contrast(0.349 * r + 0.686 * g + 0.168 * b, 0.92, 15),
    contrast(0.272 * r + 0.534 * g + 0.131 * b, 0.92, 15),
  ],
  // Pixel: colours pushed like a limited palette; the mosaic is the resize.
  pixel: (r, g, b) => saturate(r, g, b, 1.45).map((v) => contrast(v, 1.15)),
};

if (!fs.existsSync(COVERS)) {
  console.error("public/covers is not present — cannot derive skin covers.");
  process.exit(1);
}

const shared = fs.readdirSync(COVERS).filter((name) => name.endsWith(".jpg"));
let built = 0;
let skipped = 0;

const write = async (image, to, quality) => {
  if (!force && fs.existsSync(to)) {
    skipped += 1;
    return;
  }
  fs.mkdirSync(path.dirname(to), { recursive: true });
  await image.jpeg({ quality }).toFile(to);
  built += 1;
};

const oneGenre = async (file) => {
  const from = path.join(COVERS, file);
  await write(sharp(from).resize(256, 256), path.join(COVERS, "_thumbs", file), 80);
  for (const [skin, treat] of Object.entries(TREATMENTS)) {
    const full = path.join(COVERS, skin, file);
    const thumb = path.join(COVERS, "_thumbs", skin, file);
    if (!force && fs.existsSync(full) && fs.existsSync(thumb)) {
      skipped += 2;
      continue;
    }
    let image = sharp(from);
    if (skin === "pixel") {
      image = image.resize(64, 64, { kernel: "nearest" }).resize(320, 320, { kernel: "nearest" });
    }
    const { data, info } = await image.raw().toBuffer({ resolveWithObject: true });
    for (let i = 0; i < data.length; i += info.channels) {
      const [r, g, b] = treat(data[i], data[i + 1], data[i + 2]);
      data[i] = clamp(r);
      data[i + 1] = clamp(g);
      data[i + 2] = clamp(b);
    }
    const treated = () =>
      sharp(data, { raw: { width: info.width, height: info.height, channels: info.channels } });
    await write(treated(), full, 88);
    await write(treated().resize(256, 256), thumb, 80);
  }
};

// A small pool: sharp is fast, but 159 genres x 13 outputs still adds up.
let next = 0;
const worker = async () => {
  while (next < shared.length) {
    const file = shared[next];
    next += 1;
    await oneGenre(file);
  }
};
await Promise.all(Array.from({ length: 8 }, worker));
console.log(
  `skin covers: ${built} built, ${skipped} already present, ${Object.keys(TREATMENTS).length} skins x ${shared.length} genres (+thumbs)`
);
