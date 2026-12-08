import { describe, expect, it } from "vitest";
import { listSampleLibraries } from "../../mcp/instruments";
describe("list_sample_libraries", () => {
  const listed = listSampleLibraries();
  it("lists every library the manifest declares, with its licence", () => {
    expect(listed.libraries.length).toBeGreaterThan(0);
    for (const library of listed.libraries) {
      expect(library.id, "a library with no id cannot be referenced").toBeTruthy();
      expect(library.licence, `${library.id} declares no licence`).toBeTruthy();
    }
  });
  it("names the licences that require attribution, with somewhere to point", () => {
    const attribution = listed.libraries.filter((library) => /BY/i.test(library.licence));
    expect(attribution.length, "the manifest pins a CC-BY library to exercise this path").toBeGreaterThan(0);
    for (const library of attribution) {
      expect(library.sourceUrl, `${library.id} needs attribution but declares no sourceUrl`).toBeTruthy();
      expect(listed.note).toContain(library.id);
    }
  });
  it("says a duration was not measured rather than reporting a zero", () => {
    for (const library of listed.libraries) {
      if (library.durationSeconds === undefined) {
        expect(library.problems.join(" ")).toContain("no measured duration");
      } else {
        expect(library.durationSeconds).toBeGreaterThan(0);
      }
    }
  });
  it("counts the instruments each library actually contributes", () => {
    for (const library of listed.libraries) {
      expect(Number.isInteger(library.instruments)).toBe(true);
      if (library.instruments === 0) expect(library.problems.join(" ")).toContain("contributes no instrument");
    }
  });
  it("carries the pin, so a byte-for-byte reference is reproducible", () => {
    const pinned = listed.libraries.filter((library) => library.pin !== undefined);
    expect(pinned.length, "these libraries are pinned by commit; losing that loses reproducibility").toBeGreaterThan(0);
    for (const library of pinned) expect(library.pin).toMatch(/^[0-9a-f]{7,40}$/);
  });
});
