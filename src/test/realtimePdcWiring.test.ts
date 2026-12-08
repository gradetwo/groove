import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
const source = readFileSync("src/audio/AudioEngine.ts", "utf8");
describe("realtime PDC wiring", () => {
  it("prefers a user's compensation and otherwise uses the master limiter's own latency", () => {
    expect(source).toMatch(/this\.latencyCompensationMs\s*>\s*0\s*\?\s*this\.latencyCompensationMs\s*\/\s*1000\s*:\s*this\.getMasterLimiterLatencySeconds\(\)/);
    expect(source).toMatch(/Math\.max\(0,\s*Math\.min\(requestedCompensationSec,\s*0\.035\)\)/);
  });
  it("schedules earlier by it, on both the count-in and the ordinary path", () => {
    expect(source).toMatch(/playMetronome\(now\s*\+\s*0\.035\s*-\s*compensationSec\s*\+\s*b\s*\*\s*beatSec/);
    expect(source).toMatch(/this\.nextStepTime\s*=\s*now\s*\+\s*0\.035\s*-\s*compensationSec\s*\+\s*4\s*\*\s*beatSec/);
    expect(source).toMatch(/this\.nextStepTime\s*=\s*now\s*\+\s*0\.035\s*-\s*compensationSec;/);
  });
  it("keeps the 35 ms margin and the ±100 ms clamp that bound what the compensation can be", () => {
    expect(source).toMatch(/now \+ 0\.035 - compensationSec/);
    expect(source).toMatch(/Math\.max\(-100,\s*Math\.min\(100,\s*ms\)\)/);
  });
});
