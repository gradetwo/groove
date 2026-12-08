import { describe, expect, it } from "vitest";
import { energyCurveDb } from "../../mcp/render/worker";
const channel = (seconds: number, amplitude: number, sampleRate = 8000) => {
  const data = new Float32Array(seconds * sampleRate);
  for (let i = 0; i < data.length; i += 1) data[i] = amplitude * Math.sin((2 * Math.PI * 220 * i) / sampleRate);
  return data;
};
describe("energyCurveDb", () => {
  it("rises across a build and reports the spread", () => {
    const samples = new Float32Array(8 * 8000);
    samples.set(channel(4, 0.05), 0);
    samples.set(channel(4, 0.2), 4 * 8000);
    const { curve, spreadDb } = energyCurveDb([samples], 8000);
    expect(curve).toHaveLength(8);
    expect(spreadDb).toBeGreaterThan(10);
    expect(spreadDb).toBeLessThan(14);
    expect(curve[curve.length - 1]).toBeGreaterThan(curve[0]);
  });
  it("is flat for a flat signal, so a curve cannot invent a build", () => {
    const { curve, spreadDb } = energyCurveDb([channel(4, 0.1)], 8000);
    expect(curve).toHaveLength(4);
    expect(spreadDb).toBeLessThan(1);
  });
});
