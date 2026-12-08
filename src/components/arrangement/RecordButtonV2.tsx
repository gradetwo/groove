import { useState } from "react";
import type { CaptureOutcome } from "../../audio/captureTake";
import type { PlannedTake } from "../../data/takePlanning";
import { useLanguage } from "../../i18n/LanguageContext";
export interface RecordButtonV2Props { capture: () => Promise<CaptureOutcome>; onTake?: (planned: PlannedTake) => void; disabled?: boolean; }
export function RecordButtonV2({ capture, onTake, disabled = false }: RecordButtonV2Props) {
  const { t } = useLanguage();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | undefined>(undefined);
  const start = async () => {
    setBusy(true);
    setMessage(undefined);
    const outcome = await capture();
    setBusy(false);
    if (!outcome.ok) {
      setMessage(outcome.summary);
      return;
    }
    onTake?.(outcome.planned);
  };
  return (
    <div data-testid="record-button-v2" className="flex items-center gap-3">
      <button type="button" className="h-11 shrink-0 rounded border border-[rgb(var(--d-line))] px-2 text-xs text-text disabled:opacity-50" onClick={start} disabled={busy || disabled}>
        {busy ? t("arrangement_recording") : t("arrangement_record")}
      </button>
      {message !== undefined && (
        <p role="status" data-testid="record-refusal" className="text-sm text-text opacity-80">{message}</p>
      )}
    </div>
  );
}
