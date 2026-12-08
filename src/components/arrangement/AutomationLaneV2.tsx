import { useRef, useState } from "react";
import { useLanguage } from "../../i18n/LanguageContext";
import { AUTOMATION_RANGES, type AutomationParameter, type AutomationPoint } from "../../data/automation";
const BEATS_PER_BAR = 4;
const GRAB_RADIUS_PX = 14;
export const AUTOMATION_LANE_HEIGHT = 72;
export interface AutomationLaneV2Props {
  trackName: string;
  parameter: AutomationParameter;
  points: readonly AutomationPoint[];
  pixelsPerBar: number;
  width: number;
  height?: number;
  onChange: (points: AutomationPoint[]) => void;
  testId?: string;
}
export function AutomationLaneV2({
  trackName,
  parameter,
  points,
  pixelsPerBar,
  width,
  height = AUTOMATION_LANE_HEIGHT,
  onChange,
  testId = "arrangement-automation-lane",
}: AutomationLaneV2Props) {
  const { t } = useLanguage();
  const [dragging, setDragging] = useState<AutomationPoint[] | null>(null);
  const laneRef = useRef<HTMLDivElement | null>(null);
  const shown = dragging ?? [...points];
  const { min: valueMin, max: valueMax, step: valueStep } = AUTOMATION_RANGES[parameter];
  const xOf = (atBeats: number): number => (atBeats / BEATS_PER_BAR) * pixelsPerBar;
  const valueOf = (y: number): number => {
    const ratio = 1 - Math.min(1, Math.max(0, y / height));
    return valueMin + ratio * (valueMax - valueMin);
  };
  const yOf = (value: number): number => {
    const ratio = (value - valueMin) / (valueMax - valueMin);
    return (1 - Math.min(1, Math.max(0, ratio))) * height;
  };
  const readPointer = (event: { clientX: number; clientY: number }): { atBeats: number; value: number } => {
    const rect = laneRef.current?.getBoundingClientRect();
    const x = event.clientX - (rect?.left ?? 0);
    const y = event.clientY - (rect?.top ?? 0);
    return { atBeats: Math.max(0, (x / pixelsPerBar) * BEATS_PER_BAR), value: valueOf(y) };
  };
  const sorted = (next: AutomationPoint[]): AutomationPoint[] => [...next].sort((a, b) => a.atBeats - b.atBeats);
  const replacePoint = (index: number, next: AutomationPoint): AutomationPoint[] =>
    sorted(shown.map((point, i) => (i === index ? next : point)));
  const startDrag = (index: number) => (event: React.PointerEvent<HTMLButtonElement>) => {
    event.stopPropagation();
    event.currentTarget.setPointerCapture?.(event.pointerId);
    setDragging(shown);
    dragIndex.current = index;
  };
  const dragIndex = useRef<number>(-1);
  const moveDrag = (event: React.PointerEvent<HTMLElement>) => {
    const index = dragIndex.current;
    if (index < 0) return;
    const moved = { ...shown[index]!, ...readPointer(event) };
    const next = replacePoint(index, moved);
    setDragging(next);
    dragIndex.current = next.indexOf(moved);
  };
  const endDrag = () => {
    if (dragIndex.current < 0) return;
    dragIndex.current = -1;
    if (dragging) onChange(dragging);
    setDragging(null);
  };
  const nudge = (index: number) => (event: React.KeyboardEvent<HTMLButtonElement>) => {
    const step = valueStep * (event.shiftKey ? 5 : 1);
    const delta = event.key === "ArrowUp" ? step : event.key === "ArrowDown" ? -step : 0;
    if (delta === 0) return;
    event.preventDefault();
    const point = shown[index];
    if (!point) return;
    onChange(sorted(shown.map((candidate, i) => (i === index ? { ...candidate, value: candidate.value + delta } : candidate))));
  };
  const addPoint = (event: React.PointerEvent<HTMLDivElement>) => {
    if (dragIndex.current >= 0) return;
    onChange(sorted([...shown, readPointer(event)]));
  };
  return (
    <div
      ref={laneRef}
      data-testid={testId}
      role="group"
      aria-label={`${trackName} ${t("arrangement_automation_lane")}`}
      className="relative border-t border-[rgb(var(--d-line))] bg-black/20"
      style={{ width, height }}
      onPointerMove={moveDrag}
      onPointerUp={endDrag}
      onPointerCancel={endDrag}
      onPointerDown={addPoint}
    >
      {/* The line between points, drawn once as one polyline: an element per segment would be one node per point. */}
      <svg aria-hidden="true" className="pointer-events-none absolute inset-0" width={width} height={height}>
        <polyline
          data-testid={`${testId}-curve`}
          fill="none"
          stroke="rgb(var(--d-accent, 245 183 61))"
          strokeWidth="1.5"
          points={shown.map((point) => `${xOf(point.atBeats)},${yOf(point.value)}`).join(" ")}
        />
      </svg>
      {shown.map((point, index) => (
        <button
          key={`${index}-${point.atBeats}`}
          type="button"
          data-testid={`${testId}-point-${index}`}
          aria-label={`${trackName} ${point.value.toFixed(2)} ${parameter}`}
          className="absolute h-3 w-3 -translate-x-1/2 -translate-y-1/2 rounded-full border border-black/40 bg-[rgb(var(--d-accent,245_183_61))]"
          style={{ left: xOf(point.atBeats), top: yOf(point.value) }}
          onPointerDown={startDrag(index)}
          onKeyDown={nudge(index)}
        />
      ))}
    </div>
  );
}
