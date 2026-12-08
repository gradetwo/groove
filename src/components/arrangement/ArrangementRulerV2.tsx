import { useLanguage } from "../../i18n/LanguageContext";
export const BAR_BEAT_LABEL_PX_PER_BAR = 96;
export const DEFAULT_PX_PER_BAR = 64;
export function rulerLabelFor(bar: number, pixelsPerBar: number): string {
  const number = bar + 1;
  return pixelsPerBar >= BAR_BEAT_LABEL_PX_PER_BAR ? `${number}.1` : String(number);
}
export const MIN_PX_PER_BAR = 24;
export const MAX_PX_PER_BAR = 256;
export interface ArrangementRulerV2Props { bars: number; currentBar: number; onSelectBar?: (bar: number) => void; pixelsPerBar?: number; snapLabel?: string; }
export function ArrangementRulerV2({ bars, currentBar, onSelectBar, pixelsPerBar = DEFAULT_PX_PER_BAR, snapLabel }: ArrangementRulerV2Props) {
  const { t } = useLanguage();
  const width = pixelsPerBar;
  return (
    <div data-testid="arrangement-ruler-row" className="relative flex items-stretch">
      <div data-testid="arrangement-ruler" role="group" aria-label={t("ruler_label")} className="flex items-stretch overflow-x-auto pt-1" style={{ minWidth: bars * width }}>
        {Array.from({ length: bars }, (_, bar) => (
          <button
            key={bar}
            type="button"
            data-testid={`ruler-bar-${bar}`}
            data-current={bar === currentBar ? "true" : "false"}
            aria-label={t("ruler_bar", { bar: bar + 1 })}
            aria-pressed={bar === currentBar}
            onClick={() => onSelectBar?.(bar)}
            style={{ width }}
            className={`shrink-0 h-6 border-l border-[rgb(var(--d-line))] font-['JetBrains_Mono'] text-[10px] text-left pl-1 ${
              bar === currentBar ? "bg-[rgb(var(--d-accent))] text-black" : "text-text opacity-70"
            }`}
          >
            {rulerLabelFor(bar, width)}
          </button>
        ))}
      </div>
      {/* Live's own placement: the grid spacing in the ruler's top-right corner. The id is the ruler's own, so the
          toolbar's value and this one can be asked for separately. */}
      {snapLabel !== undefined && (
        <span
          data-testid="arrangement-ruler-snap-value"
          className="pointer-events-none sticky right-1 ml-auto shrink-0 self-start rounded px-1 font-['JetBrains_Mono'] text-[10px] text-text opacity-80"
          style={{ backgroundColor: "rgb(var(--d-panel2))" }}
        >
          {snapLabel}
        </span>
      )}
    </div>
  );
}
