import React from "react";
import { Check, Loader2, TriangleAlert } from "lucide-react";
import { useLanguage } from "../../i18n/LanguageContext";
export interface SaveIndicatorStatus { status: "idle" | "saving" | "saved" | "failed"; savedAt: number | null; }
export interface SaveIndicatorProps { visible: boolean; status: SaveIndicatorStatus; }
export const SaveIndicator: React.FC<SaveIndicatorProps> = ({ visible, status }) => {
  const { t } = useLanguage();
  if (!visible || status.status === "idle") return null;
  const time = status.savedAt
    ? new Date(status.savedAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })
    : "";
  const label =
    status.status === "saved"
      ? t("save_indicator_saved")
      : status.status === "failed"
        ? t("save_indicator_failed")
        : t("save_indicator_saving");
  const tone =
    status.status === "saved"
      ? "text-text-dim border-line/60"
      : status.status === "failed"
        ? "text-amber-300 border-amber-500/50 bg-amber-500/10"
        : "text-text-sub border-line/60";
  return (
    <div className="flex justify-end mb-1">
    <div
      data-testid="save-indicator"
      data-save-status={status.status}
      role="status"
      aria-live="polite"
      title={
        status.status === "saved" && time
          ? t("save_indicator_saved_at", { time })
          : t("save_indicator_local_only")
      }
      className={`flex items-center gap-1 text-[10px] font-['JetBrains_Mono'] px-2 py-0.5 rounded-md border ${tone}`}
    >
      {status.status === "saved" && <Check className="w-3 h-3" />}
      {status.status === "saving" && <Loader2 className="w-3 h-3 animate-spin" />}
      {status.status === "failed" && <TriangleAlert className="w-3 h-3" />}
      <span>{label}</span>
    </div>
    </div>
  );
};
