import type { TrackV2 } from "../../types/arrangementV2";
import { takesInOrder } from "../../data/takeComp";
import { resolveTakeForBar } from "../../data/takeComp";
export interface TakeSelectorV2Props { track: TrackV2; bar: number; availableReferences?: readonly string[]; onSelect: (takeId: string) => void; }
export function TakeSelectorV2({ track, bar, availableReferences, onSelect }: TakeSelectorV2Props) {
  const takes = takesInOrder(track);
  const playing = resolveTakeForBar(track, bar);
  if (takes.length === 0) {
    return <div data-testid="take-selector-v2" className="text-sm text-text opacity-70">No takes recorded on this track yet.</div>;
  }
  return (
    <div data-testid="take-selector-v2" className="flex flex-wrap gap-2">
      {takes.map((take) => {
        const missing = availableReferences !== undefined && !availableReferences.includes(take.id);
        return (
          <button
            key={take.id}
            type="button"
            data-testid={`take-${take.id}`}
            className={`px-3 py-1 rounded border text-sm text-text ${playing?.id === take.id ? "border-[rgb(var(--d-accent))] bg-[rgb(var(--d-accent-soft))]" : "border-[rgb(var(--d-line))]"}`}
            aria-pressed={playing?.id === take.id}
            data-playing={playing?.id === take.id ? "true" : "false"}
            data-missing={missing ? "true" : "false"}
            onClick={() => onSelect(take.id)}
          >
            {take.label ?? take.id} {take.source === "midi" ? "(MIDI)" : "(audio)"} {missing ? "— bytes missing" : ""}
          </button>
        );
      })}
    </div>
  );
}
