import { describe, expect, it } from "vitest";
import { measure } from "../../mcp/render/worker";
const tone = (seconds: number) => {
  const sampleRate = 44_100;
  const channel = new Float32Array(sampleRate * seconds);
  for (let i = 0; i < channel.length; i += 1) channel[i] = Math.sin((2 * Math.PI * 220 * i) / sampleRate) * 0.4;
  return { channel, sampleRate };
};
describe("the analysis's light mode", () => {
  it("⭐ omits the discontinuity readings instead of reporting zero of them", () => {
    const { channel, sampleRate } = tone(2);
    const full = measure([channel], sampleRate);
    const light = measure([channel], sampleRate, { discontinuities: false });
    const wireFull = JSON.parse(JSON.stringify(full)) as Record<string, unknown>;
    const wireLight = JSON.parse(JSON.stringify(light)) as Record<string, unknown>;
    for (const field of ["discontinuities", "worstDiscontinuityDb", "worstDiscontinuitySec"]) {
      expect(field in wireFull, `${field} is in the full reply`).toBe(true);
      expect(field in wireLight, `${field} must be absent, not zero, when the scan was skipped`).toBe(false);
    }
    for (const field of ["integratedLufs", "truePeakDb", "samplePeakDb", "correlation", "centroidHz", "bandDb"]) {
      expect(light[field], `${field} survives the light mode`).toBeDefined();
      expect(light[field]).toEqual((full as Record<string, unknown>)[field]);
    }
  });
});
