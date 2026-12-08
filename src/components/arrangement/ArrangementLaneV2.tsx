import { memo, useMemo, useRef, useState } from "react";
import { deriveArrangementRegions, regionBars, type ArrangementRegion } from "../../data/arrangementLanes";
import { applyRegionCommand, dragRegion, regionCommandForKey, regionStepBars, type RegionPart } from "../../features/arrangement/regionEdit";
import { useLanguage } from "../../i18n/LanguageContext";
import type { ArrangementV2, TrackRegion } from "../../types/arrangementV2";
const REGION_RESIZE_HANDLE_WIDTH = 24;
export interface ArrangementLaneV2Props {
  arrangement: ArrangementV2;
  pixelsPerBar: number;
  selectedTrackId?: string;
  onSelectTrack?: (trackId: string) => void;
  snapBars?: number;
  onRegionChange?: (trackId: string, before: TrackRegion, after: TrackRegion) => void;
}
const Region = memo(function Region({
  region,
  pixelsPerBar,
  arrangementBars,
  snapBars,
  label,
  resizeLabel,
  emptyLabel,
  isCurrent,
  onSelect,
  onRange,
}: {
  region: ArrangementRegion;
  pixelsPerBar: number;
  arrangementBars: number;
  snapBars: number | undefined;
  label: string;
  resizeLabel: string;
  emptyLabel: string;
  isCurrent: boolean;
  onSelect?: () => void;
  onRange?: (before: TrackRegion, after: TrackRegion) => void;
}) {
  const [preview, setPreview] = useState<TrackRegion | null>(null);
  const gesture = useRef<{ part: RegionPart; startX: number; from: TrackRegion; latest: TrackRegion } | null>(null);
  const shown: TrackRegion = preview ?? { startBar: region.startBar, endBar: region.endBar };
  const bars = shown.endBar - shown.startBar;
  const begin = (part: RegionPart) => (event: React.PointerEvent) => {
    if (onRange === undefined) return;
    event.stopPropagation();
    onSelect?.();
    const from: TrackRegion = { startBar: region.startBar, endBar: region.endBar };
    gesture.current = { part, startX: event.clientX, from, latest: from };
    try {
      (event.currentTarget as HTMLElement).setPointerCapture?.(event.pointerId);
    } catch {
      // A synthetic pointer (a test) has no capture; the gesture still works through the bubbled moves.
    }
  };
  const onDragMove = (event: React.PointerEvent) => {
    const current = gesture.current;
    if (current === null || onRange === undefined) return;
    const next = dragRegion(current.from, current.part, event.clientX - current.startX, pixelsPerBar, event.altKey ? undefined : snapBars, arrangementBars);
    current.latest = next;
    setPreview(next);
  };
  const endDrag = (event: React.PointerEvent) => {
    const current = gesture.current;
    gesture.current = null;
    setPreview(null);
    try {
      (event.currentTarget as HTMLElement).releasePointerCapture?.(event.pointerId);
    } catch {
      // See `begin`: nothing to release for a synthetic pointer.
    }
    if (current === null || onRange === undefined) return;
    if (current.latest.startBar === current.from.startBar && current.latest.endBar === current.from.endBar) return;
    onRange(current.from, current.latest);
  };
  const onRegionKeyDown = (event: React.KeyboardEvent) => {
    if (onRange === undefined) return;
    const command = regionCommandForKey(event.key, event.shiftKey);
    if (command === null) return;
    event.preventDefault();
    const next = applyRegionCommand(shown, command, regionStepBars(snapBars), arrangementBars);
    if (next.startBar === shown.startBar && next.endBar === shown.endBar) return;
    onRange(shown, next);
  };
  return (
    <div className="flex items-center" style={{ height: "var(--arr-track-h, 96px)" }}>
      <button
        type="button"
        data-testid={`arrangement-region-${region.trackId}`}
        data-start-bar={shown.startBar}
        data-end-bar={shown.endBar}
        data-bars={bars}
        aria-label={label}
        aria-current={isCurrent ? "true" : undefined}
        onClick={onSelect}
        onPointerDown={begin("move")}
        onPointerMove={onDragMove}
        onPointerUp={endDrag}
        onPointerCancel={endDrag}
        onKeyDown={onRegionKeyDown}
        className={`relative shrink-0 overflow-hidden rounded border border-[rgb(var(--d-line))] bg-white/5 text-left ${
          onRange === undefined ? "" : "cursor-grab touch-none"
        }`}
        style={{ width: bars * pixelsPerBar, height: "calc(var(--arr-track-h, 96px) - 12px)" }}
      >
        {/* Bar boundaries, so the region can be read against the ruler. One node per bar and no more: a gridline
            per sixteenth would be sixteen times the DOM for a line the zoom can already imply. */}
        {Array.from({ length: Math.max(0, Math.ceil(bars) - 1) }, (_, index) => (
          <span key={index} aria-hidden="true" className="absolute top-0 h-full border-l border-[rgb(var(--d-line))]" style={{ left: (index + 1) * pixelsPerBar }} />
        ))}
        {/* The miniature: drawn above the gridlines, and not reachable by pointer or keyboard. */}
        <span aria-hidden="true" data-testid={`arrangement-miniature-${region.trackId}`} className="pointer-events-none absolute inset-x-0 bottom-0.5 top-0.5">
          {region.miniatures.map((miniature) => (
            <span
              key={`${miniature.pitch}:${miniature.x.toFixed(4)}`}
              data-miniature="note"
              data-pitch={miniature.pitch}
              className="absolute top-0 h-full rounded-[1px]"
              style={{
                left: `${miniature.x * 100}%`,
                width: `${Math.max(0.4, miniature.width * 100)}%`,
                background: "rgb(var(--d-accent))",
                opacity: miniature.alpha,
              }}
            />
          ))}
        </span>
        {/* Said in words rather than implied by an empty box: "no notes" is a state, an empty lane is a question. */}
        {region.miniatures.length === 0 && <span className="absolute bottom-0.5 left-1 text-[9px] text-text opacity-60">{emptyLabel}</span>}
        {/*
          The resize handle, on the right edge inside the block — the ported editor's second gesture, on the edge this
          surface has room for (see `REGION_RESIZE_HANDLE_WIDTH`). A `separator` rather than a second button, exactly
          as `ArrangementPanel`'s resize band is: a button inside a button is not a thing the DOM has.
          Its test id is the **Studio editor's own** (`arrangement-resize-<id>`), not `arrangement-region-…`: that
          prefix is the region block's, and every criterion in `arrangementGrid.test.tsx` reads it as "one node per
          track". A second node under that prefix would have quietly changed what those criteria count.
        */}
        <span
          data-testid={`arrangement-resize-${region.trackId}`}
          role="separator"
          aria-label={resizeLabel}
          aria-disabled={onRange === undefined ? true : undefined}
          onPointerDown={begin("resize")}
          onPointerMove={onDragMove}
          onPointerUp={endDrag}
          onPointerCancel={endDrag}
          style={{ width: REGION_RESIZE_HANDLE_WIDTH }}
          className={`absolute inset-y-0 right-0 ${onRange === undefined ? "" : "cursor-col-resize touch-none"}`}
        />
      </button>
    </div>
  );
});
export const ArrangementLaneV2 = memo(function ArrangementLaneV2({ arrangement, pixelsPerBar, selectedTrackId, onSelectTrack, snapBars, onRegionChange }: ArrangementLaneV2Props) {
  const { t } = useLanguage();
  const { regions, nameOf, arrangementBars } = useMemo(() => {
    const collapsedFolders = new Set<string>();
    const names = new Map<string, string>();
    for (let i = 0; i < arrangement.tracks.length; i++) {
      const track = arrangement.tracks[i]!;
      names.set(track.id, track.name);
      if (track.collapsed && track.kind === "folder") collapsedFolders.add(track.id);
    }
    const hidden = new Set<string>();
    if (collapsedFolders.size > 0) {
      for (let i = 0; i < arrangement.tracks.length; i++) {
        const track = arrangement.tracks[i]!;
        if (track.parentId && collapsedFolders.has(track.parentId)) hidden.add(track.id);
      }
    }
    const derived = deriveArrangementRegions(arrangement);
    const visible = hidden.size > 0 ? derived.filter((r) => !hidden.has(r.trackId)) : derived;
    return { regions: visible, nameOf: names, arrangementBars: regionBars(arrangement) };
  }, [arrangement]);
  return (
    <div data-testid="arrangement-lane" role="group" aria-label={t("lanes_label")} className="flex flex-col">
      {regions.map((region) => {
        const name = nameOf.get(region.trackId) ?? region.trackId;
        const bars = region.endBar - region.startBar;
        return (
          <Region
            key={region.trackId}
            region={region}
            pixelsPerBar={pixelsPerBar}
            arrangementBars={arrangementBars}
            snapBars={snapBars}
            label={t("region_label", { name, from: region.startBar + 1, to: region.endBar })}
            resizeLabel={t("region_resize_label", { name })}
            emptyLabel={t("region_empty")}
            isCurrent={region.trackId === selectedTrackId}
            {...(onSelectTrack ? { onSelect: () => onSelectTrack(region.trackId) } : {})}
            {...(onRegionChange ? { onRange: (before: TrackRegion, after: TrackRegion) => onRegionChange(region.trackId, before, after) } : {})}
          />
        );
      })}
    </div>
  );
});
