import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const args = process.argv.slice(2);
const explicit = args.filter((a) => a.startsWith("--dir=")).map((a) => a.slice("--dir=".length));
const dirs = (explicit.length > 0 ? explicit : ["public/covers", "dist/covers"]).map((d) => path.resolve(ROOT, d));
const SKINS = new Set(["default", "minimal", "comic", "soviet", "sovietYears", "pixel"]);
const offenses = [];
let allowed = 0;
for (const dir of dirs) {
  if (!fs.existsSync(dir)) continue;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const relative = `${path.relative(ROOT, dir)}/${entry.name}`;
    if (entry.isFile()) {
      if (entry.name.endsWith(".jpg") || entry.name === "CREDITS.md") allowed += 1;
      else offenses.push(`${relative} (only .jpg files — and CREDITS.md — belong at this level)`);
      continue;
    }
    if (entry.name === "_thumbs") {
      for (const child of fs.readdirSync(path.join(dir, entry.name), { withFileTypes: true })) {
        if (!child.isDirectory()) {
          if (child.name.endsWith(".jpg")) allowed += 1;
          else offenses.push(`${relative}/${child.name}`);
          continue;
        }
        for (const file of fs.readdirSync(path.join(dir, entry.name, child.name))) {
          if (file.endsWith(".jpg")) allowed += 1;
          else offenses.push(`${relative}/${child.name}/${file}`);
        }
      }
      continue;
    }
    if (SKINS.has(entry.name)) {
      for (const file of fs.readdirSync(path.join(dir, entry.name))) {
        if (file.endsWith(".jpg")) allowed += 1;
        else offenses.push(`${relative}/${file}`);
      }
      continue;
    }
    offenses.push(`${relative} (unknown directory in a covers tree)`);
  }
}
if (offenses.length > 0) {
  console.error(`❌ ${offenses.length} non-artwork item(s) under a covers tree:`);
  for (const offense of offenses.slice(0, 25)) console.error(`   - ${offense}`);
  if (offenses.length > 25) console.error(`   … and ${offenses.length - 25} more`);
  console.error(
    "\n   Cover-production tooling and scratch work belong in `tools/covers/`, which is outside `public/` and therefore\n" +
      "   never copied into `dist`. Artwork is `<genre>.jpg`, `<skin>/<genre>.jpg` and `_thumbs/**`."
  );
  process.exit(1);
}
console.log(`✅ covers payload: ${allowed} artwork file(s), nothing else`);
