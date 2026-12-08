import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { ALL_GENRES } from "../data/genres";
import { SKINS } from "../data/skins";
const COVERS_DIR = path.join(process.cwd(), "public", "covers");
describe("genre covers", () => {
  it("ships one JPEG per genre", () => {
    expect(fs.existsSync(COVERS_DIR), "public/covers").toBe(true);
    const missing = ALL_GENRES.filter((genre) => !fs.existsSync(path.join(COVERS_DIR, `${genre.id}.jpg`)));
    expect(missing.map((genre) => genre.id)).toEqual([]);
  });
  it("has no truncated or empty cover", () => {
    const tooSmall = ALL_GENRES.filter((genre) => {
      const file = path.join(COVERS_DIR, `${genre.id}.jpg`);
      if (!fs.existsSync(file)) return true;
      const { size } = fs.statSync(file);
      return size < 2048;
    });
    expect(tooSmall.map((genre) => genre.id)).toEqual([]);
  });
  it("leaves no orphan cover behind", () => {
    const ids = new Set(ALL_GENRES.map((genre) => `${genre.id}.jpg`));
    const orphans = fs.readdirSync(COVERS_DIR).filter((name) => name.endsWith(".jpg") && !ids.has(name));
    expect(orphans).toEqual([]);
  });
  it("ships a complete set for every skin whose artwork is present", () => {
    for (const skin of SKINS) {
      const dir = path.join(COVERS_DIR, skin.id);
      if (!fs.existsSync(dir)) {
        // eslint-disable-next-line no-console
        console.log(`covers: no public/covers/${skin.id}/ in this checkout — artwork is a deploy-time asset drop`);
        continue;
      }
      const missing = ALL_GENRES.filter((genre) => !fs.existsSync(path.join(dir, `${genre.id}.jpg`)));
      expect(missing.map((genre) => genre.id), `${skin.id}: missing covers`).toEqual([]);
      const tooSmall = ALL_GENRES.filter((genre) => fs.statSync(path.join(dir, `${genre.id}.jpg`)).size < 2048);
      expect(tooSmall.map((genre) => genre.id), `${skin.id}: truncated covers`).toEqual([]);
      const ids = new Set(ALL_GENRES.map((genre) => `${genre.id}.jpg`));
      const orphans = fs .readdirSync(dir)
        .filter((name) => name.endsWith(".jpg") && !ids.has(name));
      expect(orphans, `${skin.id}: orphan covers`).toEqual([]);
    }
  });
  it("records where the images come from", () => {
    const credits = fs.readFileSync(path.join(COVERS_DIR, "CREDITS.md"), "utf8");
    expect(credits).toMatch(/picsum/i);
    expect(credits).toMatch(/Unsplash/i);
  });
});
