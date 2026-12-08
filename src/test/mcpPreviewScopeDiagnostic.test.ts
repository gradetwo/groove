import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
const SOURCE = "mcp/registryArrangement.ts";
function previewHandler(): string {
  const text = readFileSync(SOURCE, "utf8");
  const start = text.indexOf('name: "render_arrangement_preview"');
  if (start < 0) return "";
  const rest = text.slice(start);
  const next = rest.indexOf('name: "render_arrangement"');
  return next < 0 ? rest : rest.slice(0, next);
}
describe("the preview reports track ids that matched nothing", () => {
  it("⭐ derives the unmatched ids from the arrangement's own lanes", () => {
    const body = previewHandler();
    const missing = ["unknownTrackIds", "knownTrackIds", "lanes.tracks"].filter((needle) => !body.includes(needle));
    expect(missing).toEqual([]);
  });
  it("⭐ carries them in the reply and explains them", () => {
    const body = previewHandler();
    expect({ inReply: body.includes("...(unknownTrackIds.length ? { unknownTrackIds }"), explained: /no lane has the id/.test(body) }) .toEqual({ inReply: true, explained: true });
  });
  it("⭐ still measures, so a moved handler cannot pass quietly", () => {
    const body = previewHandler();
    expect({ found: body.length > 1000, hasHandler: body.includes("handler: async") }) .toEqual({ found: true, hasHandler: true });
  });
  it("⭐ names a one-sided span instead of silently rendering the whole arrangement (finding F03)", () => {
    const source = readFileSync(resolve(__dirname, "../../mcp/registryArrangement.ts"), "utf8");
    const sentences = [...source.matchAll(/only \$\{args\.startBar === undefined \? "endBar" : "startBar"\} was given/g)];
    expect(sentences.length, "one sentence per range-taking handler").toBe(2);
    expect(source, "and it travels as a named field").toContain("...(halfSpan ? { halfSpan } : {})");
    expect(source, "and in the arrangement's problems, where a caller reads diagnoses").toContain("...(halfSpan ? [halfSpan] : [])");
  });
});
