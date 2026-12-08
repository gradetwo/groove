import { describe, expect, it } from "vitest";
import { execFileSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parseSfz } from "../audio/sfz/parse";
import { playbackForNote } from "../audio/sfz/regionPlayback";
import { readWav } from "../../scripts/lib/wav.mjs";
import { measureToneHz } from "../../scripts/lib/pitch.mjs";
import { buildFixture, buildMultiFixture } from "../../scripts/sfizz_oracle.mjs";
import { writeMidi } from "../../scripts/lib/midi.mjs";
const SFIZZ = process.env.SFIZZ_RENDER ?? "sfizz_render";
const available = (() => {
  try {
    execFileSync(SFIZZ, ["--help"], { stdio: "ignore" });
    return true;
  } catch {
    return false;
  }
})();
const SR = 44100;
const WINDOW = { offset: 0.08, length: 0.22 };
function expectRenderCoversTheWindow(wav: { frames: number; sampleRate: number }, label: string) {
  const needed = Math.ceil((WINDOW.offset + WINDOW.length) * wav.sampleRate);
  expect(wav.frames, `${label}: the render holds ${wav.frames} frames, which does not cover the ${needed} the measurement window needs`).toBeGreaterThanOrEqual(needed);
}
describe.skipIf(!available)("A4 — sfizz's output against this project's mapping", () => {
  it("chooses the same region and produces the same pitch, note for note", () => {
    const dir = mkdtempSync(join(tmpdir(), "sfizz-agree-"));
    const fixture = buildMultiFixture(dir);
    const regions = parseSfz(readFileSync(join(dir, "multi.sfz"), "utf8"));
    expect(regions).toHaveLength(3);
    const out = join(dir, "multi.wav");
    execFileSync(SFIZZ, ["--sfz", join(dir, "multi.sfz"), "--midi", join(dir, "phrase.mid"), "--wav", out, "-s", String(SR)], { stdio: "ignore" });
    expect(existsSync(out)).toBe(true);
    const wav = readWav(out);
    expectRenderCoversTheWindow(wav, "the multi-note render");
    const measured: Array<{ note: number; expectedHz: number; measuredHz: number }> = [];
    fixture.notes.forEach((note, index) => {
      const playback = playbackForNote(regions, note);
      expect(playback, `no region covers note ${note}`).not.toBeNull();
      const source = fixture.regions.find((region) => region.name === playback!.sample);
      expect(source, `the chosen sample ${playback!.sample} is not one of the fixture's`).toBeDefined();
      const expectedHz = source!.freq * playback!.ratio;
      const startedAt = index * 0.6 + WINDOW.offset;
      const pitch = measureToneHz(wav, { fromSeconds: startedAt, toSeconds: startedAt + WINDOW.length });
      expect(pitch, `no pitch measured for note ${note}`).not.toBeNull();
      measured.push({ note, expectedHz, measuredHz: pitch!.hz });
      expect(Math.abs(pitch!.hz - expectedHz) / expectedHz, `note ${note}: expected ${expectedHz.toFixed(2)} Hz, sfizz produced ${pitch!.hz.toFixed(2)} Hz`).toBeLessThan(0.01);
    });
    expect(new Set(measured.map((entry) => Math.round(entry.expectedHz))).size).toBe(4);
    console.log("   A4 agreement (this project's mapping vs sfizz's render):");
    for (const entry of measured) console.log(`     note ${entry.note}: expected ${entry.expectedHz.toFixed(2)} Hz, sfizz ${entry.measuredHz.toFixed(2)} Hz`);
  });
  it("plays a controller-tuned region at the pitch sfizz produces for it", () => {
    const dir = mkdtempSync(join(tmpdir(), "sfizz-tune-"));
    const { sourceFrames } = buildFixture(dir);
    writeFileSync(join(dir, "tuned.sfz"), "<control>\nset_cc1=127\n<region> sample=tone.wav pitch_keycenter=60 tune_cc1=1200\n");
    const regions = parseSfz(readFileSync(join(dir, "tuned.sfz"), "utf8"));
    expect(regions[0]!.tuneCents).toBeCloseTo(1200, 6);
    const playback = playbackForNote(regions, 60)!;
    const expectedHz = 440 * playback.ratio;
    const out = join(dir, "tuned.wav");
    execFileSync(SFIZZ, ["--sfz", join(dir, "tuned.sfz"), "--midi", join(dir, "note.mid"), "--wav", out, "-s", String(SR)], { stdio: ["ignore", "pipe", "pipe"] });
    const wav = readWav(out);
    expectRenderCoversTheWindow(wav, "the controller-tuned render");
    const pitch = measureToneHz(wav, { fromSeconds: WINDOW.offset, toSeconds: WINDOW.offset + WINDOW.length });
    expect(pitch, "no pitch measured").not.toBeNull();
    console.log(`   A4 controller tuning: expected ${expectedHz.toFixed(2)} Hz, sfizz ${pitch!.hz.toFixed(2)} Hz (source ${sourceFrames} frames at 440 Hz)`);
    expect(Math.abs(pitch!.hz - expectedHz) / expectedHz).toBeLessThan(0.01);
  });
  it("plays a curve-1 region at the pitch sfizz produces, where the two shapes differ by an octave", () => {
    const dir = mkdtempSync(join(tmpdir(), "sfizz-curve-"));
    const { sourceFrames } = buildFixture(dir);
    writeFileSync(join(dir, "curved.sfz"), "<control>\nset_cc90=32\n<region> sample=tone.wav pitch_keycenter=60 tune_cc90=1200 tune_curvecc90=1\n");
    const regions = parseSfz(readFileSync(join(dir, "curved.sfz"), "utf8"));
    const playback = playbackForNote(regions, 60)!;
    const expectedHz = 440 * playback.ratio;
    const out = join(dir, "curved.wav");
    execFileSync(SFIZZ, ["--sfz", join(dir, "curved.sfz"), "--midi", join(dir, "note.mid"), "--wav", out, "-s", String(SR)], { stdio: ["ignore", "pipe", "pipe"] });
    const wav = readWav(out);
    expectRenderCoversTheWindow(wav, "the curve-1 render");
    const pitch = measureToneHz(wav, { fromSeconds: WINDOW.offset, toSeconds: WINDOW.offset + WINDOW.length });
    expect(pitch, "no pitch measured").not.toBeNull();
    console.log(`   A4 curve 1 at CC 32: expected ${expectedHz.toFixed(2)} Hz, sfizz ${pitch!.hz.toFixed(2)} Hz (source ${sourceFrames} frames at 440 Hz)`);
    expect(Math.abs(pitch!.hz - expectedHz) / expectedHz).toBeLessThan(0.01);
  });
});
describe.skipIf(!available)("sfizz's own reading of a sample path containing a space", () => {
  it("plays the unquoted form and is silent on the quoted one, which is why the parser reads the spaces", () => {
    const dir = mkdtempSync(join(tmpdir(), "sfizz-space-"));
    buildFixture(dir);
    const spaced = join(dir, "space dir");
    mkdirSync(spaced, { recursive: true });
    copyFileSync(join(dir, "tone.wav"), join(spaced, "tone.wav"));
    writeFileSync(join(dir, "unquoted.sfz"), "<region> sample=space dir/tone.wav pitch_keycenter=60 lokey=0 hikey=127\n");
    writeFileSync(join(dir, "quoted.sfz"), '<region> sample="space dir/tone.wav" pitch_keycenter=60 lokey=0 hikey=127\n');
    const render = (sfz: string, wav: string) => {
      execFileSync(SFIZZ, ["--sfz", join(dir, sfz), "--midi", join(dir, "note.mid"), "--wav", join(dir, wav), "-s", String(SR)], { stdio: "ignore" });
      return readWav(join(dir, wav));
    };
    const unquoted = render("unquoted.sfz", "unquoted.wav");
    const quoted = render("quoted.sfz", "quoted.wav");
    expect(unquoted.peak, "sfizz no longer plays an unquoted path with a space").toBeGreaterThan(0.05);
    expect(quoted.peak, "sfizz now accepts the quoted form, so the parser's rule needs revisiting").toBeLessThan(0.001);
  });
});
