import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
const gate = readFileSync(resolve(__dirname, "../components/AudioStartGate.tsx"), "utf8");
const locale = readFileSync(resolve(__dirname, "../i18n/locales/common.ts"), "utf8");
describe("the audio gate's slow start", () => {
  it("⭐ says nothing up front, and explains itself only after real waiting", () => {
    expect(gate, "the flag is state, not a constant").toContain("const [slow, setSlow] = useState(false)");
    expect(gate, "it is armed while busy").toMatch(/if \(!busy\) \{[\s\S]*?setTimeout\(\(\) => setSlow\(true\), 2500\)/);
    expect(gate, "and the sentence is rendered only when it is set").toMatch(/\{busy && slow && \(/);
    expect(gate, "with its own test id").toContain('data-testid="audio-gate-slow"');
  });
  it("⭐ names the two things that actually take that long, in both languages", () => {
    const at = locale.indexOf("audio_gate_still_starting:");
    expect(at, "the string exists").toBeGreaterThan(-1);
    const block = locale.slice(at, at + 420);
    expect(block, "English names the permission prompt").toMatch(/allow audio/i);
    expect(block, "and the catalogue").toMatch(/instrument catalogue/i);
    expect(block, "Chinese says the same").toMatch(/浏览器可能正在询问/);
    expect(block, "and the catalogue too").toMatch(/乐器目录/);
  });
});
