import { describe, expect, it } from "vitest";
import { listCatalogueInstruments } from "../../mcp/instruments";
const CALLS = 1000;
const FASTEST_CALL_CAP_MS = 1.5;
describe("the catalogue cache is not more expensive than the build it skips", () => {
  it(`answers a repeated catalogue call in under ${FASTEST_CALL_CAP_MS} ms`, { timeout: 60000 }, () => {
    const first = listCatalogueInstruments({});
    expect(first.instruments.length).toBeGreaterThan(0);
    let last = first;
    let fastestMs = Number.POSITIVE_INFINITY;
    for (let i = 0; i < CALLS; i++) {
      const t0 = performance.now();
      last = listCatalogueInstruments({});
      fastestMs = Math.min(fastestMs, performance.now() - t0);
    }
    expect(last.instruments.length).toBe(first.instruments.length);
    expect(last.libraries).toEqual(first.libraries);
    expect(fastestMs).toBeLessThan(FASTEST_CALL_CAP_MS);
  });
});
