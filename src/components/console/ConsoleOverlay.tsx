import React from "react";
import type { AudioEngine, DrumKitType } from "../../audio/AudioEngine";
import { useLanguage } from "../../i18n/LanguageContext";
import { ConsolePanel, type ConsolePanelStore } from "./ConsolePanel";
export interface ConsoleOverlayProps {
  isOpen: boolean;
  engine: AudioEngine | null;
  store: ConsolePanelStore;
  drumKit?: DrumKitType;
  isPlaying?: boolean;
  onToggleTransport?: () => void;
  onOpenStudio?: () => void;
  onClose: () => void;
}
export const ConsoleOverlay: React.FC<ConsoleOverlayProps> = ({
  isOpen,
  engine,
  store,
  drumKit,
  isPlaying,
  onToggleTransport,
  onOpenStudio,
  onClose,
}) => {
  const { t } = useLanguage();
  if (!isOpen || !engine) return null;
  return (
    <div data-testid="console-overlay" className="fixed inset-0 z-50 flex items-end justify-center">
      {/* Backdrop: clicking anywhere outside the desk dismisses it. */}
      <div data-testid="console-overlay-backdrop" className="absolute inset-0 bg-black/70 backdrop-blur-sm" onClick={onClose} aria-hidden="true" />
      <div data-testid="console-overlay-panel" aria-label={t("console_title")} className="relative max-h-[88vh] w-full overflow-y-auto border-t border-accent/40 bg-bg shadow-[0_-12px_48px_rgba(0,0,0,0.6)]">
        <ConsolePanel engine={engine} store={store} drumKit={drumKit} isPlaying={isPlaying} onToggleTransport={onToggleTransport} onOpenStudio={onOpenStudio} onClose={onClose} variant="overlay" />
      </div>
    </div>
  );
};
