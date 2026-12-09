import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useLanguage } from "../../i18n/LanguageContext";
import { InstrumentLibraryV2 } from "./InstrumentLibraryV2";
import { instrumentDisplayName } from "./instrumentDisplayName";
import type { InstrumentChoice } from "./TrackListV2";
export interface InstrumentBrowserV2Props {
  trackId: string;
  trackName: string;
  assetId?: string;
  instruments: readonly InstrumentChoice[];
  onChangeInstrument: (trackId: string, assetId: string) => void;
  onAudition?: (assetId: string) => void;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  scope?: "header" | "row";
}
export function InstrumentBrowserV2({
  trackId,
  trackName,
  assetId,
  instruments,
  onChangeInstrument,
  onAudition,
  open,
  onOpenChange,
  scope = "row",
}: InstrumentBrowserV2Props) {
  const suffix = scope === "header" ? "-header" : "";
  const { t } = useLanguage();
  const current = instruments.find((instrument) => instrument.assetId === assetId);
  const slotRef = useRef<HTMLDivElement | null>(null);
  const [anchor, setAnchor] = useState<{ left: number; top: number; width: number; maxHeight: number } | null>(null);
  useEffect(() => {
    if (!open) return;
    const place = () => {
      const rect = slotRef.current?.getBoundingClientRect();
      if (!rect) return;
      const width = Math.min(352, window.innerWidth - 16);
      const left = Math.max(8, Math.min(rect.left, window.innerWidth - width - 8));
      const below = rect.bottom + 4;
      const minimumPanel = 180;
      const wanted = below + 140 <= window.innerHeight ? below : Math.max(8, rect.top - 4 - 320);
      const top = Math.max(8, Math.min(wanted, Math.max(8, window.innerHeight - minimumPanel - 8)));
      const maxHeight = Math.max(minimumPanel, Math.min(560, window.innerHeight - top - 8));
      setAnchor({ left, top, width, maxHeight });
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onOpenChange(false);
    };
    place();
    window.addEventListener("resize", place, { passive: true });
    window.addEventListener("scroll", place, { capture: true, passive: true });
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("resize", place);
      window.removeEventListener("scroll", place, true);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [open, onOpenChange]);
  return (
    <div
      data-testid={`instrument-slot-${trackId}${suffix}`}
      ref={slotRef}
      className={`relative flex flex-col gap-1 ${scope === "row" ? "min-h-11 min-w-[6.5rem] sm:min-h-0 sm:min-w-0" : "min-h-11 sm:min-h-0"}`}
    >
      <button
        type="button"
        aria-label={`${trackName} instrument`}
        aria-expanded={open}
        data-testid={`instrument-open-${trackId}${suffix}`}
        onClick={() => onOpenChange(!open)}
        title={current ? current.name : t("instrument_choose")}
        className="min-h-11 sm:min-h-7 min-w-0 truncate rounded border border-[rgb(var(--d-line))] px-1 text-left text-[10px] text-text transition-colors hover:border-[rgb(var(--d-accent))]/60"
      >
        {/*
          The track's instrument by name, or the invitation to choose one when it plays none yet.
          The brief's own example is "SFZ: Salamander Grand" / "Drums: 808", and this is the name without the prefix:
          the panel behind the chip already says which library and category the instrument came from, so repeating it
          in a 10 px chip would cost the words that identify the instrument itself.
        */}
        {current ? instrumentDisplayName(current.name) : t("instrument_choose")}
      </button>
      {open &&
        anchor &&
        createPortal(
          <div
            data-testid={`instrument-panel-${trackId}${suffix}`}
            role="dialog"
            aria-label={`${trackName} instrument`}
            style={{ left: anchor.left, top: anchor.top, width: anchor.width, maxHeight: anchor.maxHeight }}
            className="fixed z-[60] flex flex-col overflow-y-auto overscroll-contain rounded-lg border border-line bg-panel shadow-2xl"
          >
            <div className="flex items-center justify-between gap-2 border-b border-line px-2 py-1">
              <span className="min-w-0 truncate text-[10px] uppercase tracking-[0.12em] text-text-dim">{trackName}</span>
              <button
                type="button"
                data-testid={`instrument-panel-close-${trackId}${suffix}`}
                aria-label={t("close")}
                onClick={() => onOpenChange(false)}
                className="min-h-11 min-w-11 shrink-0 rounded text-xs text-text-dim hover:text-text sm:min-h-0 sm:min-w-0"
              >
                ×
              </button>
            </div>
            <InstrumentLibraryV2
              instruments={instruments}
              currentAssetId={assetId}
              {...(onAudition ? { onAudition } : {})}
              onChoose={(chosen) => {
                onChangeInstrument(trackId, chosen);
                onOpenChange(false);
              }}
            />
          </div>,
          document.body
        )}
    </div>
  );
}
