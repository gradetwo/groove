import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { cleanup, fireEvent, render } from "@testing-library/react";
import { LanguageProvider } from "../i18n/LanguageContext";
import { AutomationLaneV2 } from "../components/arrangement/AutomationLaneV2";
import type { AutomationParameter, AutomationPoint } from "../data/automation";
const PIXELS_PER_BAR = 100;
const WIDTH = 400;
const LANE_ID = "automation-lane-t1";
function placeLane(container: HTMLElement, height: number): HTMLElement {
  const lane = container.querySelector<HTMLElement>(`[data-testid='${LANE_ID}']`);
  if (!lane) throw new Error("the lane did not render");
  lane.getBoundingClientRect = () =>
    ({ left: 0, top: 0, right: WIDTH, bottom: height, width: WIDTH, height, x: 0, y: 0, toJSON: () => ({}) }) as DOMRect;
  return lane;
}
function mount(points: AutomationPoint[], onChange = vi.fn(), parameter: AutomationParameter = "gainDb") {
  const view = render(
    <LanguageProvider>
      <AutomationLaneV2 trackName="Keys" parameter={parameter} points={points} pixelsPerBar={PIXELS_PER_BAR} width={WIDTH} onChange={onChange} testId={LANE_ID} />
    </LanguageProvider>
  );
  return { view, lane: placeLane(view.container, 72), onChange };
}
const pointAt = (container: HTMLElement, index: number) =>
  container.querySelector<HTMLElement>(`[data-testid='${LANE_ID}-point-${index}']`);
beforeEach(() => cleanup());
afterEach(() => cleanup());
describe("the automation lane", () => {
  it("⭐ draws one handle per point, at the beat and level it was given", () => {
    const { view } = mount([{ atBeats: 0, value: 0 }, { atBeats: 4, value: -12 }]);
    const first = pointAt(view.container, 0);
    const second = pointAt(view.container, 1);
    expect(first).toBeTruthy();
    expect(second).toBeTruthy();
    expect(second!.style.left).toBe(`${PIXELS_PER_BAR}px`);
    const top = parseFloat(first!.style.top);
    const below = parseFloat(second!.style.top);
    expect(below, "−12 dB is drawn below 0 dB").toBeGreaterThan(top);
    expect(top, "0 dB is not the very top of a range that reaches +6").toBeGreaterThan(0);
  });
  it("⭐ writes nothing while the pointer is down, and the whole curve once on release", () => {
    const { view, lane, onChange } = mount([{ atBeats: 0, value: 0 }, { atBeats: 4, value: -12 }]);
    const handle = pointAt(view.container, 1)!;
    fireEvent.pointerDown(handle, { pointerId: 1, clientX: PIXELS_PER_BAR, clientY: 52.3 });
    fireEvent.pointerMove(lane, { pointerId: 1, clientX: PIXELS_PER_BAR * 1.5, clientY: 36 });
    fireEvent.pointerMove(lane, { pointerId: 1, clientX: PIXELS_PER_BAR * 2, clientY: 0 });
    expect(onChange, "the model is untouched until the gesture ends").not.toHaveBeenCalled();
    fireEvent.pointerUp(lane, { pointerId: 1, clientX: PIXELS_PER_BAR * 2, clientY: 0 });
    expect(onChange, "one release is one edit").toHaveBeenCalledTimes(1);
    const written = onChange.mock.calls[0]![0] as AutomationPoint[];
    expect(written, "and it carries the curve, not one point").toHaveLength(2);
    const moved = written.find((point) => point.atBeats > 4)!;
    expect(moved.atBeats, "two bars in").toBeCloseTo(8, 1);
    expect(moved.value, "the top of the range, +6 dB").toBeCloseTo(6, 1);
    expect(written.find((point) => point.atBeats === 0)!.value).toBe(0);
  });
  it("⭐ a press on empty lane adds a point, so an empty lane is not a dead end", () => {
    const { lane, onChange } = mount([]);
    fireEvent.pointerDown(lane, { pointerId: 1, clientX: PIXELS_PER_BAR / 2, clientY: 36 });
    expect(onChange).toHaveBeenCalledTimes(1);
    const written = onChange.mock.calls[0]![0] as AutomationPoint[];
    expect(written).toHaveLength(1);
    expect(written[0]!.atBeats).toBeCloseTo(2, 5);
  });
  it("⭐ nudges a point from the keyboard, which is the path a touch-only drag cannot offer", () => {
    const { view, onChange } = mount([{ atBeats: 0, value: -6 }]);
    const handle = pointAt(view.container, 0)!;
    fireEvent.keyDown(handle, { key: "ArrowUp" });
    expect(onChange).toHaveBeenCalledTimes(1);
    const written = onChange.mock.calls[0]![0] as AutomationPoint[];
    expect(written[0]!.value, "one dB up").toBeCloseTo(-5, 5);
    expect(written[0]!.atBeats, "and the position is untouched").toBe(0);
  });
});
describe("a lane for a parameter other than the level", () => {
  it("⭐ maps a pan on the −1…1 scale, not on the level's dB scale", () => {
    const { view } = mount([{ atBeats: 0, value: -1 }, { atBeats: 4, value: 1 }], vi.fn(), "pan");
    const low = pointAt(view.container, 0)!;
    const high = pointAt(view.container, 1)!;
    expect(parseFloat(low.style.top), "−1 sits at the bottom").toBeGreaterThan(60);
    expect(parseFloat(high.style.top), "+1 sits at the top").toBeLessThan(12);
  });
  it("⭐ maps a send on the 0…1 scale, so a half-wet send is halfway up", () => {
    const { view } = mount([{ atBeats: 0, value: 0 }, { atBeats: 4, value: 1 }], vi.fn(), "sendA");
    const dry = parseFloat(pointAt(view.container, 0)!.style.top);
    const wet = parseFloat(pointAt(view.container, 1)!.style.top);
    expect(dry, "0 is the bottom").toBeGreaterThan(60);
    expect(wet, "1 is the top").toBeLessThan(12);
  });
  it("⭐ writes the curve under the lane's own parameter, so a pan edit is stored as a pan", () => {
    const { view, lane, onChange } = mount([{ atBeats: 0, value: 0 }], vi.fn(), "pan");
    fireEvent.pointerDown(lane, { pointerId: 1, clientX: 0, clientY: 36 });
    fireEvent.pointerUp(lane, { pointerId: 1, clientX: 0, clientY: 36 });
    expect(onChange).toHaveBeenCalledTimes(1);
    const written = onChange.mock.calls[0]![0] as AutomationPoint[];
    expect(Math.abs(written[0]!.value), "a pan value near centre").toBeLessThan(0.2);
  });
});
