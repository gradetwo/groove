import React from "react";
import { Modal } from "../ui/Modal";
import { useLanguage } from "../i18n/LanguageContext";
import { Keyboard, Navigation, Music, BookOpen } from "lucide-react";
export type ShortcutScope = "studio" | "arrangement" | "global";
export interface ShortcutsModalProps { isOpen: boolean; onClose: () => void; onOpenHelp?: () => void; scope?: ShortcutScope; }
export const ShortcutsModal: React.FC<ShortcutsModalProps> = ({ isOpen, onClose, onOpenHelp, scope = "global" }) => {
  const { t, isZh } = useLanguage();
  const isMac = typeof navigator !== "undefined" && /Mac|iPod|iPhone|iPad/.test(navigator.platform || navigator.userAgent);
  const modKey = isMac ? "⌘" : "Ctrl";
  const navigationShortcuts = [
    { keys: ["g", "s"], desc: t("shortcut_nav_studio") },
    { keys: ["g", "c"], desc: t("shortcut_nav_chords") },
    { keys: ["g", "g"], desc: t("shortcut_nav_galaxy") },
    { keys: ["g", "t"], desc: t("shortcut_nav_timeline") },
    { keys: ["g", "v"], desc: t("shortcut_nav_story") },
    { keys: ["g", "m"], desc: t("shortcut_nav_compare") },
    { keys: ["g", "q"], desc: t("shortcut_nav_challenge") },
    { keys: ["g", "r"], desc: t("shortcut_nav_masterclasses") },
    { keys: ["g", "z"], desc: t("shortcut_nav_analyzer") },
    { keys: ["g", "k"], desc: t("shortcut_nav_kick") },
    { keys: [modKey, "K"], desc: t("shortcut_nav_search") },
    { keys: ["?"], desc: t("shortcut_nav_panel") },
    { keys: ["Esc"], desc: t("shortcut_nav_close") },
  ];
  const studioShortcuts = [
    { keys: ["Space"], desc: t("shortcut_studio_play_pause") },
    { keys: ["D"], desc: t("shortcut_studio_drums_only") },
    { keys: ["O"], desc: t("shortcut_studio_scope") },
    { keys: [modKey, "Z"], desc: t("shortcut_studio_undo") },
    { keys: [modKey, isMac ? "⇧Z" : "Y"], desc: t("shortcut_studio_redo") },
    { keys: ["↑", "↓", "←", "→"], desc: t("shortcut_studio_grid_navigate") },
    { keys: ["Enter", "Space"], desc: t("shortcut_studio_toggle_step") },
    { keys: ["Home", "End"], desc: t("shortcut_studio_jump_edges") },
    { keys: ["V"], desc: t("shortcut_studio_velocity") },
    { keys: ["E"], desc: t("shortcut_studio_euclidean") },
    { keys: [isMac ? "⌥" : "Alt", "K"], desc: t("shortcut_studio_musical_typing") },
  ];
  const arrangementShortcuts = [
    { keys: [modKey, "Z"], desc: t("shortcut_arrangement_undo") },
    { keys: [modKey, "⇧Z"], desc: t("shortcut_arrangement_redo") },
    { keys: [modKey, "Y"], desc: t("shortcut_arrangement_redo_alias") },
  ];
  return (
    <Modal isOpen={isOpen} onClose={onClose} title={t("shortcut_modal_title")} className="max-w-2xl">
      <div className="space-y-6 max-h-[75vh] overflow-y-auto pr-1">
        {/* Navigation Section */}
        <div>
          <div className="flex items-center gap-2 text-accent text-xs font-bold uppercase tracking-wider mb-3">
            <Navigation className="w-4 h-4" />
            <span>{t("shortcut_section_navigation")}</span>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            {navigationShortcuts.map((sc, idx) => (
              <div key={idx} className="flex items-center justify-between p-2.5 rounded-xl bg-panel2 border border-line-subtle">
                <span className="text-xs text-text-sub font-medium">{sc.desc}</span>
                <div className="flex items-center gap-1">
                  {sc.keys.map((k, kIdx) => (
                    <kbd key={kIdx} className="px-2 py-0.5 min-w-[22px] text-center text-xs font-mono font-bold bg-[#1d2028] text-text border border-line rounded shadow-sm">{k}</kbd>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </div>
        {/* Studio Sequencer Section — only where that listener is mounted (see `ShortcutScope`). */}
        <div>
          <div className="flex items-center gap-2 text-[#45e0c9] text-xs font-bold uppercase tracking-wider mb-3">
            <Music className="w-4 h-4" />
            <span>{t("shortcut_section_studio")}</span>
          </div>
          {scope === "studio" ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {studioShortcuts.map((sc, idx) => (
                <div key={idx} className="flex items-center justify-between p-2.5 rounded-xl bg-panel2 border border-line-subtle">
                  <span className="text-xs text-text-sub font-medium">{sc.desc}</span>
                  <div className="flex items-center gap-1">
                    {sc.keys.map((k, kIdx) => (
                      <kbd key={kIdx} className="px-2 py-0.5 min-w-[22px] text-center text-xs font-mono font-bold bg-[#1d2028] text-text border border-line rounded shadow-sm">{k}</kbd>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <p data-testid="shortcut-studio-scope-note" className="text-xs text-text-sub">{t("shortcut_studio_scope_note")}</p>
          )}
        </div>
        {/**
         * ⭐ **The arrangement's section — where `/new` is, and the row that used to be missing on purpose.**
         *
         * This is the other half of the `scope` rule rather than an exception to it. The rule has always been "print
         * only what the current surface keeps"; hiding Ctrl+Z on `/new` was correct while the arrangement had no
         * history, and it stops being correct the moment one exists — leaving it hidden would be the same defect
         * inverted, a reference that stays silent about a key that now works.
         */}
        <div>
          <div className="flex items-center gap-2 text-accent text-xs font-bold uppercase tracking-wider mb-3">
            <Keyboard className="w-4 h-4" />
            <span>{t("shortcut_section_arrangement")}</span>
          </div>
          {scope === "arrangement" ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {arrangementShortcuts.map((sc, idx) => (
                <div key={idx} className="flex items-center justify-between p-2.5 rounded-xl bg-panel2 border border-line-subtle">
                  <span className="text-xs text-text-sub font-medium">{sc.desc}</span>
                  <div className="flex items-center gap-1">
                    {sc.keys.map((k, kIdx) => (
                      <kbd key={kIdx} className="px-2 py-0.5 min-w-[22px] text-center text-xs font-mono font-bold bg-[#1d2028] text-text border border-line rounded shadow-sm">{k}</kbd>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <p data-testid="shortcut-arrangement-scope-note" className="text-xs text-text-sub">{t("shortcut_arrangement_scope_note")}</p>
          )}
        </div>
        {/* Link to Full Manual & Tutorials */}
        {onOpenHelp && (
          <div className="pt-3 border-t border-line/60 flex items-center justify-between">
            <span className="text-xs text-text-sub">{isZh ? "需要完整的声学实验与编曲教学？" : "Need complete DAW & acoustic tutorials?"}</span>
            <button
              onClick={() => {
                onClose();
                onOpenHelp();
              }}
              className="text-xs text-accent hover:underline flex items-center gap-1 font-semibold"
            >
              <BookOpen className="w-3.5 h-3.5" />
              <span>{t("help_mobile_entry_label")}</span>
            </button>
          </div>
        )}
      </div>
    </Modal>
  );
};
