import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import { Ruler } from "../components/sequencer/Ruler";
const COLOUR_EMOJI = /\u{1F300}-\u{1FAFF}|\uFE0F/u;
function renderRuler(overrides: Partial<React.ComponentProps<typeof Ruler>> = {}) {
  return render(
    <Ruler
      stepCount={16}
      timeSignature="4/4"
      stepsPerBar={16}
      groupSize={4}
      isRulerDragging={false}
      isZh
      barCount={2}
      onDuplicateBar1={() => {}}
      {...overrides}
    />
  );
}
describe("the ruler draws icons, not emoji", () => {
  it("gives the duplicate-bar control an SVG icon instead of a pictograph", () => {
    const { container } = renderRuler();
    const button = screen.getByTitle(/将第 1 小节快速复制到所有小节/);
    expect(button.querySelector("svg"), "the control must carry a real icon").not.toBeNull();
    expect(
      COLOUR_EMOJI.test(button.textContent ?? ""),
      `colour emoji left in the label: ${JSON.stringify(button.textContent)}`
    ).toBe(false);
    expect((button.textContent ?? "").trim()).toBe("复制B1");
    expect(COLOUR_EMOJI.test(container.textContent ?? "")).toBe(false);
  });
  it("says the same thing in English", () => {
    renderRuler({ isZh: false });
    const button = screen.getByTitle(/Duplicate Bar 1 to all bars/);
    expect((button.textContent ?? "").trim()).toBe("Dup B1");
  });
  it("renders the control exactly when the action is available", () => {
    const { unmount } = renderRuler();
    expect(screen.queryByTitle(/将第 1 小节快速复制到所有小节/)).not.toBeNull();
    unmount();
    renderRuler({ onDuplicateBar1: undefined });
    expect(screen.queryByTitle(/将第 1 小节快速复制到所有小节/)).toBeNull();
  });
});
