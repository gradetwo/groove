import { describe, it, expect } from "vitest";
import {
  GLUE_COMP_ATTACK_SEC,
  GLUE_COMP_KNEE_DB,
  GLUE_COMP_RATIO,
  GLUE_COMP_HOLD_MS,
  GLUE_COMP_RELEASE_SEC,
  GLUE_COMP_THRESHOLD_DB,
  GlueCompressorKernel,
  glueCompressorReductionDb,
  resolveGlueCompressorOptions,
} from "../audio/GlueCompressor";
const SAMPLE_RATE = 44100;
const LOUD = 0.8;
const QUIET = 0.2;
const survival = (separateDetector: boolean): number => {
  const kernel = new GlueCompressorKernel({ sampleRate: SAMPLE_RATE });
  const detect = separateDetector ? LOUD : null;
  for (let i = 0; i < Math.round(SAMPLE_RATE * 0.3); i += 1) kernel.processSample(LOUD, detect);
  const loudN = Math.round(SAMPLE_RATE * 0.05);
  let loudSum = 0;
  for (let i = 0; i < loudN; i += 1) loudSum += kernel.processSample(LOUD, detect);
  const dipN = Math.round(SAMPLE_RATE * 0.4);
  const tailN = Math.round(SAMPLE_RATE * 0.02);
  let tailSum = 0;
  for (let i = 0; i < dipN; i += 1) {
    const value = kernel.processSample(QUIET, detect);
    if (i >= dipN - tailN) tailSum += value;
  }
  return tailSum / tailN / QUIET / (loudSum / loudN / LOUD);
};
describe("GLUE — the bus compressor follows a detector of its own", () => {
  it("keeps a dip that the programme's own detector would have refilled", () => {
    const withDetector = survival(true);
    const selfDetected = survival(false);
    expect(withDetector).toBeLessThan(1.02);
    expect(selfDetected).toBeGreaterThan(withDetector * 1.4);
    expect(selfDetected).toBeLessThan(1.56);
  });
  it("does not refill a sidechain-length dip even when the programme detects itself", () => {
    const survivalForDip = (dipSec: number) => {
      const kernel = new GlueCompressorKernel({ sampleRate: SAMPLE_RATE, holdMs: GLUE_COMP_HOLD_MS });
      const loudN = Math.round(SAMPLE_RATE * 0.2);
      let loudSum = 0;
      for (let i = 0; i < loudN; i += 1) loudSum += kernel.processSample(LOUD, null);
      const dipN = Math.round(SAMPLE_RATE * dipSec);
      const tailN = Math.round(SAMPLE_RATE * 0.02);
      let tailSum = 0;
      for (let i = 0; i < dipN; i += 1) {
        const value = kernel.processSample(QUIET, null);
        if (i >= dipN - tailN) tailSum += value;
      }
      return tailSum / tailN / QUIET / (loudSum / loudN / LOUD);
    };
    expect(survivalForDip(0.15)).toBeLessThan(1.02);
    expect(survivalForDip(0.6)).toBeGreaterThan(1.3);
  });
  it("computes a soft knee that is continuous at both corners", () => {
    const options = resolveGlueCompressorOptions({ sampleRate: SAMPLE_RATE });
    const slope = 1 - 1 / GLUE_COMP_RATIO;
    expect(glueCompressorReductionDb(GLUE_COMP_THRESHOLD_DB - GLUE_COMP_KNEE_DB / 2 - 0.01, options)).toBe(0);
    const top = GLUE_COMP_THRESHOLD_DB + GLUE_COMP_KNEE_DB / 2;
    expect(glueCompressorReductionDb(top, options)).toBeCloseTo((GLUE_COMP_KNEE_DB / 2) * slope, 9);
    expect(glueCompressorReductionDb(top + 10, options)).toBeCloseTo((GLUE_COMP_KNEE_DB / 2 + 10) * slope, 9);
  });
  it("defaults to the stage it replaces, and clamps what it cannot use", () => {
    const options = resolveGlueCompressorOptions({});
    expect(options.thresholdDb).toBe(GLUE_COMP_THRESHOLD_DB);
    expect(options.kneeDb).toBe(GLUE_COMP_KNEE_DB);
    expect(options.ratio).toBe(GLUE_COMP_RATIO);
    expect(options.attackSec).toBe(GLUE_COMP_ATTACK_SEC);
    expect(options.releaseSec).toBe(GLUE_COMP_RELEASE_SEC);
    expect(resolveGlueCompressorOptions({ ratio: 0.2 }).ratio).toBe(1);
    expect(resolveGlueCompressorOptions({ attackSec: -1 }).attackSec).toBe(0);
    expect(resolveGlueCompressorOptions({ thresholdDb: Number.NaN }).thresholdDb).toBe(GLUE_COMP_THRESHOLD_DB);
  });
  it("reports the reduction it is applying, and reset clears it", () => {
    const kernel = new GlueCompressorKernel({ sampleRate: SAMPLE_RATE });
    for (let i = 0; i < 8000; i += 1) kernel.processSample(LOUD, LOUD);
    expect(kernel.gainReductionDb).toBeGreaterThan(0);
    kernel.reset();
    expect(kernel.gainReductionDb).toBe(0);
  });
});
