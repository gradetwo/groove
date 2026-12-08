import React from "react";
import { Play, X } from "lucide-react";
import { useLanguage } from "../../i18n/LanguageContext";
export interface FirstRunPromptProps { visible: boolean; onDismiss: () => void; }
export const FirstRunPrompt: React.FC<FirstRunPromptProps> = ({ visible, onDismiss }) => {
  const { t } = useLanguage();
  if (!visible) return null;
  return (
    <div data-testid="first-run-prompt" role="note" className="flex min-w-0 shrink items-center gap-2 mb-2 px-3 py-2 rounded-xl border border-accent/30 bg-accent/10 text-xs text-text">
      {/**
        * ⭐ **One action, and it is the transport's** (fifth evaluation, P3: "Listen 與 Play 重複" — two controls doing the
        * same thing an inch apart). The hint's sentence points at Play, Play is right below it, and the hook retires the
        * hint the moment playback starts — so the duplicate button added nothing but a second way to be confused.
        */}
      <span className="flex-1 min-w-0 truncate">{t("first_run_prompt_text")}</span>
      <button
        type="button"
        onClick={onDismiss}
        data-testid="first-run-prompt-dismiss"
        aria-label={t("first_run_prompt_dismiss")}
        title={t("first_run_prompt_dismiss")}
        className="flex min-h-11 min-w-11 sm:min-h-0 sm:min-w-0 items-center justify-center rounded-lg text-text-dim hover:text-text hover:bg-white/10 transition-colors shrink-0"
      >
        <X className="w-3.5 h-3.5" />
      </button>
    </div>
  );
};
