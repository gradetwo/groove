import { describe, expect, it } from "vitest";
import { describeCatalogueStatus } from "../data/sampleCatalogueStatus";
const base = { configured: true, loading: false, ready: false, problems: [] as string[], assetCount: 0 };
describe("describeCatalogueStatus", () => {
  it("says a missing mirror is not a fault, when nothing is configured", () => {
    const status = describeCatalogueStatus({ ...base, configured: false });
    expect(status.phase).toBe("unconfigured");
    expect(status.summary).toMatch(/No sample mirror is configured/);
  });
  it("separates a manifest served as HTML from a broken manifest", () => {
    const status = describeCatalogueStatus({ ...base, problems: ["manifest: manifest is not valid JSON: Unexpected token '<'"] });
    expect(status.phase).toBe("failed");
    expect(status.summary).toMatch(/stale deployment, not a broken manifest/);
    expect(status.detail[0]).toMatch(/not valid JSON/);
  });
  it("does not blame deployment for an ordinary fetch failure", () => {
    const status = describeCatalogueStatus({ ...base, problems: ["manifest: 404 from /samples/manifest.json"] });
    expect(status.summary).toMatch(/could not be loaded/);
    expect(status.summary).not.toMatch(/stale deployment/);
  });
  it("distinguishes an empty catalogue from an unreadable one", () => {
    const empty = describeCatalogueStatus({ ...base, ready: true, assetCount: 0 });
    expect(empty.phase).toBe("empty");
    expect(empty.summary).toMatch(/described no usable instruments/);
  });
  it("counts what is available, and reports loading while it is", () => {
    expect(describeCatalogueStatus({ ...base, loading: true }).phase).toBe("loading");
    const ready = describeCatalogueStatus({ ...base, ready: true, assetCount: 1 });
    expect(ready.phase).toBe("ready");
    expect(ready.summary).toMatch(/1 instrument available/);
    expect(describeCatalogueStatus({ ...base, ready: true, assetCount: 3 }).summary).toMatch(/3 instruments available/);
  });
});
describe("describeRuntimeStatus", () => {
  it("reads a runtime's own fields, so a caller cannot forget one", async () => {
    const { describeRuntimeStatus } = await import("../data/sampleCatalogueStatus");
    const { createCatalogueRuntime } = await import("../data/sampleCatalogueRuntime");
    const runtime = createCatalogueRuntime({ root: "" });
    expect(describeRuntimeStatus(runtime).phase).toBe("unconfigured");
  });
  it("reports loading while a fetch is in flight, and ready once it resolves", async () => {
    const { describeRuntimeStatus } = await import("../data/sampleCatalogueStatus");
    const { createCatalogueRuntime } = await import("../data/sampleCatalogueRuntime");
    let release: (() => void) | null = null;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const runtime = createCatalogueRuntime({
      root: "https://cdn.example",
      fetchImpl: async () => {
        await gate;
        return { ok: true, status: 200, text: async () => JSON.stringify({ version: 1, entries: [{ id: "k", name: "K", licence: "CC0", prefix: "k", sfz: "k.sfz", durationSeconds: 1, files: [{ path: "k.sfz", bytes: 1 }] }] }) };
      },
    });
    const pending = runtime.load();
    expect(describeRuntimeStatus(runtime).phase).toBe("loading");
    release!();
    await pending;
    expect(describeRuntimeStatus(runtime).phase).toBe("ready");
  });
});
