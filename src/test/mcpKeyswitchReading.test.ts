import { describe, expect, it } from "vitest";
import { createRequire } from "node:module";
import { headlessNoteResolution, HEADLESS_PACKAGE, headlessUnavailableMessage } from "../../mcp/render/headless";
import { TOOLS } from "../../mcp/registry";
import { catalogueAssetById } from "../../mcp/instruments";
const headlessInstalled = ((): boolean => {
  try {
    createRequire(import.meta.url)(HEADLESS_PACKAGE);
    return true;
  } catch {
    return false;
  }
})();
const tool = () => {
  const found = TOOLS.find((candidate) => candidate.name === "render_instrument_note");
  expect(found, "render_instrument_note is not declared").toBeTruthy();
  return found!;
};
describe("the note resolution the MCP surface reports", () => {
  it("carries the articulation the file's keyswitch selected, and its name", () => {
    const resolved = headlessNoteResolution({ samplePath: "../Samples/darkblack/reg/darkblack_e2_f_rr1.wav", ratio: 1, rootKey: 40, switchState: 31, switchLabel: "Pluck" });
    expect(resolved.switchState).toBe(31);
    expect(resolved.switchLabel).toBe("Pluck");
    expect(resolved.samplePath).toContain("darkblack_e2_f_rr1.wav");
    expect(resolved.rootKey).toBe(40);
  });
  it("omits them rather than inventing a value when the file has no keyswitch", () => {
    const resolved = headlessNoteResolution({ samplePath: "a.wav", ratio: 1, rootKey: 60 });
    expect("switchState" in resolved).toBe(false);
    expect("switchLabel" in resolved).toBe(false);
  });
  it("still refuses to fall back when the Node host's package is missing", () => {
    const message = headlessUnavailableMessage(new Error("Cannot find module 'node-web-audio-api'"));
    expect(message).toContain("node-web-audio-api");
    expect(message).toContain("npm i -D node-web-audio-api");
    expect(message).toContain("No browser render was started instead");
    expect(message).toContain("HEADLESS_CORE_PLAN");
  });
});
describe.skipIf(!headlessInstalled)("render_instrument_note reports the keyswitch through the tool", () => {
  it("names the articulation that answered, in the file's own words", async (context) => {
    const assetId = "karoryfer-black-and-blue-basses:01-darkblack-keysw";
    if (!catalogueAssetById(assetId)?.sfz) {
      console.warn(`SKIP  keyswitch reading: ${assetId} is not in this checkout's catalogue`);
      context.skip();
      return;
    }
    let reply: Record<string, unknown>;
    try {
      reply = (await tool().handler({ assetId, midi: 40, headless: true, seconds: 0.4 })) as Record<string, unknown>;
    } catch (error) {
      if (/fetch|network|ENOTFOUND|ECONNREFUSED|HTTP \d|neither address/i.test((error as Error).message)) {
        console.warn(`SKIP  keyswitch reading: sample mirror unreachable — ${(error as Error).message}`);
        context.skip();
        return;
      }
      throw error;
    }
    const text = JSON.stringify(reply);
    if (/fetch|network|ENOTFOUND|ECONNREFUSED|HTTP \d|neither address/i.test(text)) {
      console.warn(`SKIP  keyswitch reading: sample mirror unreachable — ${text.slice(0, 300)}`);
      context.skip();
      return;
    }
    expect(reply.engine, `the Node host was asked for and must be the one that answered: ${text.slice(0, 300)}`).toBe("node-web-audio-api");
    const resolved = reply.resolved as Record<string, unknown>;
    expect(resolved.switchState, `switchState missing from ${JSON.stringify(resolved)}`).toBe(31);
    expect(resolved.switchLabel).toBe("Pluck");
  }, 180_000);
});
