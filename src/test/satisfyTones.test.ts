import { describe, expect, it } from "vitest";
import { satisfyTones, validateProsody } from "../../mcp/prosody";
const TONES = [1, 2, 3, 4, 0, 5];
describe("satisfyTones", () => {
  it("leaves a melody that is already correct untouched", () => {
    const pitches = [60, 60, 64, 56];
    const tones = [1, 2, 2, 4];
    const result = satisfyTones(pitches, tones);
    expect(result.adjusted).toBe(0);
    expect(result.pitches).toEqual(pitches);
    expect(result.remaining).toBe(0);
  });
  it("repairs the melodies that reversal-prone inputs produce, for two hundred seeded shapes", () => {
    let seed = 12345;
    const rand = (n: number) => {
      seed = (seed * 1103515245 + 12345) % 2147483648;
      return seed % n;
    };
    let repairedSome = 0;
    for (let trial = 0; trial < 200; trial += 1) {
      const length = 2 + rand(14);
      const tones = Array.from({ length }, () => TONES[rand(TONES.length)]!);
      const pitches = Array.from({ length }, () => 48 + rand(24));
      const before = validateProsody({ tones, pitches, threshold: 2 }).warnings.length;
      const result = satisfyTones(pitches, tones, { range: [36, 84] });
      const after = validateProsody({ tones, pitches: result.pitches, threshold: 2 }).warnings.length;
      expect(after, `trial ${trial}: ${JSON.stringify({ tones, pitches, out: result.pitches })}`).toBe(0);
      expect(result.remaining).toBe(0);
      if (before > 0) repairedSome += 1;
    }
    expect(repairedSome).toBeGreaterThan(20);
  });
  it("holds the note when the range will not allow the direction asked for", () => {
    const result = satisfyTones([36, 40], [1, 4], { range: [36, 36] });
    expect(result.pitches).toEqual([36, 36]);
    expect(result.remaining).toBe(0);
  });
  it("is a no-op for an empty or single-note melody, which has no interval to reverse", () => {
    expect(satisfyTones([], []).pitches).toEqual([]);
    expect(satisfyTones([60], [4]).pitches).toEqual([60]);
    expect(satisfyTones([60], [4]).remaining).toBe(0);
  });
  it("respects the same threshold the validator uses, rather than inventing one", () => {
    const pitches = [60, 56];
    const tones = [1, 4];
    expect(validateProsody({ tones, pitches, threshold: 5 }).warnings).toEqual([]);
    expect(satisfyTones(pitches, tones, { threshold: 5 }).adjusted).toBe(0);
  });
});
describe("generateMelody and the tones", () => {
  const base = { tonic: 60, mode: "minor" as const, bars: 4, seed: 7, density: 0.6 };
  it("produces a melody that passes the prosody check when it is given the words' tones", async () => {
    const { generateMelody } = await import("../../mcp/melody");
    const tones = [2, 4, 4, 3, 1, 2, 4, 3, 1, 1, 4, 2];
    const melody = generateMelody({ ...base, tones });
    const sounding = melody.pitch.filter((_, index) => melody.steps[index]! > 0);
    const checked = Math.min(tones.length, sounding.length);
    expect(checked).toBeGreaterThan(3);
    const { warnings } = validateProsody({ tones: tones.slice(0, checked), pitches: sounding.slice(0, checked) });
    expect(warnings, JSON.stringify(warnings)).toEqual([]);
    expect(melody.prosody?.remaining).toBe(0);
  });
  it("is byte-identical to the old output when no tones are given", async () => {
    const { generateMelody } = await import("../../mcp/melody");
    const withoutTones = generateMelody(base);
    const withEmpty = generateMelody({ ...base, tones: [] });
    expect(withEmpty.pitch).toEqual(withoutTones.pitch);
    expect(withEmpty.steps).toEqual(withoutTones.steps);
    expect(withoutTones.prosody).toBeUndefined();
    expect("prosody" in withEmpty).toBe(false);
  });
  it("keeps rhythm and form while moving pitches, which is what makes it a repair rather than a rewrite", async () => {
    const { generateMelody } = await import("../../mcp/melody");
    const plain = generateMelody({ ...base, seed: 11, density: 0.7 });
    const toned = generateMelody({ ...base, seed: 11, density: 0.7, tones: [4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4] });
    expect(toned.steps).toEqual(plain.steps);
    expect(toned.velocity).toEqual(plain.velocity);
    expect(toned.contour).toEqual(plain.contour);
    expect(toned.prosody?.adjusted ?? 0).toBeGreaterThan(0);
  });
});
