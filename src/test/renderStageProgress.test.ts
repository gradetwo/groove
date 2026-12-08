import { describe, expect, it } from "vitest";
import { createRenderProgress } from "../../mcp/render/progress";
const collect = () => {
  const sent: Array<{ progress: number; message: string }> = [];
  const reporter = createRenderProgress("token", (_token, progress, _total, message) => sent.push({ progress, message }));
  return { sent, reporter: reporter! };
};
describe("the render's stage progress", () => {
  it("⭐ delivers the encode's own announcement at the progress the render finished on", () => {
    const { sent, reporter } = collect();
    reporter.reportOf(1000, 1000, "render finished; writing the file");
    reporter.reportOf(1000, 1000, "encoding MP3 — 300s of audio at 192 kbps");
    expect(sent.map((entry) => entry.message)).toEqual(["render finished; writing the file", "encoding MP3 — 300s of audio at 192 kbps"]);
  });
  it("⭐ still refuses a repeat, and still refuses to go backwards", () => {
    const { sent, reporter } = collect();
    reporter.reportOf(500, 1000, "halfway");
    reporter.reportOf(500, 1000, "halfway");
    reporter.reportOf(400, 1000, "a different sentence");
    expect(sent.map((entry) => entry.message)).toEqual(["halfway"]);
  });
});
