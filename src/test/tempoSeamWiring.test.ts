import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
const source = readFileSync("src/audio/WavExporter.ts", "utf8");
describe("the tempo seam", () => {
  it("reads a map off the pattern and branches on whether one is there", () => {
    expect(source).toMatch(/const patternTempo = \(pattern as \{ tempoTrack\?: TempoPoint\[\] \}\)\.tempoTrack \?\? \[\];/);
    expect(source).toMatch(/const tempoAware = patternTempo\.length > 0;/);
  });
  it("keeps the literal old expressions on the no-map side", () => {
    expect(source).toMatch(/const stepTimeAt = \(step: number\): number => \(timing \? timing\.starts\[step\]! : step \* stepDur\);/);
    expect(source).toMatch(/const stepLengthAt = \(step: number\): number => \(timing \? timing\.lengthAt\(step\) : stepDur\);/);
    expect(source).toMatch(/const totalDurationSec = \(timing \? timing\.total : totalSteps \* stepDur\) \+ tailSec;/);
    expect(source).toMatch(/const timing = tempoAware\s*\?\s*stepTiming\(/);
    expect(source).toMatch(/const timing = tempoAware[\s\S]{0,200}?:\s*null;/);
  });
  it("uses them at the two sites that were linear in the constant", () => {
    expect(source).toMatch(/const unswungTime = stepTimeAt\(step\)(\s*-\s*[A-Za-z0-9_.]+)?;/);
    expect(source).toMatch(/const swingOffset = swingOffsetSeconds\(step, effSwing, stepLengthAt\(step\)\);/);
  });
});
