import { useRef } from "react";
import { applyLoopKey, loopLabel, resizeLoop, type LoopRange } from "../../data/arrangementLoop";
import { useLanguage } from "../../i18n/LanguageContext";
export interface LoopBraceV2Props { loop: LoopRange; pixelsPerBar: number; bars: number; onChange?: (loop: LoopRange) => void; }
const HANDLE_WIDTH = 44;
export function LoopBraceV2({ loop, pixelsPerBar, bars, onChange }: LoopBraceV2Props) {
  const { t } = useLanguage();
  const drag = useRef<{ part: "start" | "end"; x: number; from: LoopRange } | undefined>(undefined);
  const onKeyDown = (part: "rock" | "start" | "end") => (event: React.KeyboardEvent<HTMLElement>) => {
    const next = applyLoopKey(loop, part, event.key, event.shiftKey, bars);
    if (next === undefined) return;
    event.preventDefault();
    onChange?.(next);
  };
  const startDrag = (part: "start" | "end") => (event: React.PointerEvent<HTMLButtonElement>) => {
    if (onChange === undefined) return;
    drag.current = { part, x: event.clientX, from: loop };
    event.currentTarget.setPointerCapture?.(event.pointerId);
    event.preventDefault();
  };
  const onMove = (event: React.PointerEvent<HTMLButtonElement>) => {
    const current = drag.current;
    if (!current) return;
    const deltaBars = Math.round((event.clientX - current.x) / pixelsPerBar);
    if (deltaBars === 0) return;
    onChange?.(resizeLoop(current.from, current.part, deltaBars, bars));
  };
  const endDrag = (event: React.PointerEvent<HTMLButtonElement>) => {
    if (!drag.current) return;
    drag.current = undefined;
    event.currentTarget.releasePointerCapture?.(event.pointerId);
  };
  const x = (bar: number) => bar * pixelsPerBar;
  const width = Math.max(0, (loop[1] - loop[0]) * pixelsPerBar);
  const handleProps = (part: "start" | "end") => ({
    onPointerDown: startDrag(part),
    onPointerMove: onMove,
    onPointerUp: endDrag,
    onPointerCancel: endDrag,
    onKeyDown: onKeyDown(part),
    "data-testid": `loop-brace-${part}`,
    "aria-disabled": onChange === undefined ? true : undefined,
    style: { left: x(part === "start" ? loop[0] : loop[1]) - HANDLE_WIDTH / 2, width: HANDLE_WIDTH, touchAction: "none" as const },
  });
  return (
    <div data-testid="loop-brace" data-loop-start={loop[0]} data-loop-end={loop[1]} className="absolute inset-y-0 left-0">
      {/* The span itself. `pointer-events-none` on purpose: it is a picture of which bars repeat, and the handles
          below are the targets. A movable middle (Bitwig's model) is reachable from the keyboard rock instead. */}
      <span aria-hidden="true" data-testid="loop-brace-span" className="pointer-events-none absolute top-0 h-1.5 rounded-sm border-x-2 border-t-2 border-[rgb(var(--d-accent))]" style={{ left: x(loop[0]), width }} />
      <button type="button" {...handleProps("start")} aria-label={t("loop_start_label", { from: loop[0] + 1, to: loop[1] })} className="absolute top-0 z-20 flex h-11 items-center justify-start">
        <span aria-hidden="true" className="h-3 w-0.5 bg-[rgb(var(--d-accent))]" />
      </button>
      <button type="button" {...handleProps("end")} aria-label={t("loop_end_label", { from: loop[0] + 1, to: loop[1] })} className="absolute top-0 z-20 flex h-11 items-center justify-end">
        <span aria-hidden="true" className="h-3 w-0.5 bg-[rgb(var(--d-accent))]" />
      </button>
      {/*
        The keyboard's way to **move** the whole brace. A drag of the middle is the mouse's version (Bitwig), and a
        drag needs an equivalent that is not a drag (2.5.7) — so the middle is a real control here rather than a
        picture, and it moves the span by whole bars with the arrows.
        It is transparent rather than invisible, and it takes pointer events: a control the user cannot pick up with
        the pointer would be a keyboard-only affordance, and Bitwig's "drag the middle to move it" is the half of the
        convention the brief explicitly adopts.
      */}
      <button
        type="button"
        data-testid="loop-brace-move"
        aria-label={t("loop_move_label", { from: loop[0] + 1, to: loop[1] })}
        onKeyDown={onKeyDown("rock")}
        className="absolute z-10 h-3 opacity-0"
        style={{ left: x(loop[0]) + HANDLE_WIDTH / 2, width: Math.max(0, width - HANDLE_WIDTH) }}
      />
      {/* The value, readable rather than inferred from two thin lines: "bars 3–6" is what the arrows changed. It is
          positioned at the brace rather than at the corner of the ruler, where the snap value's own readout lives. */}
      <span data-testid="loop-brace-value" className="absolute top-6 whitespace-nowrap font-['JetBrains_Mono'] text-[10px] text-[rgb(var(--d-accent))]" style={{ left: x(loop[0]) }}>
        {loopLabel(loop)}
      </span>
    </div>
  );
}
