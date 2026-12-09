import { memo, useEffect, useRef, useState } from "react";
import { AudioLines, ChevronDown, Download, FileAudio, FileText, FolderKanban, Layers, Loader2, Package, Upload } from "lucide-react";
import { useLanguage } from "../../i18n/LanguageContext";
const remainingLabel = (progress: { fraction: number; elapsedSec: number }): string => {
  const remaining = Math.max(1, Math.round((progress.elapsedSec * (1 - progress.fraction)) / Math.max(0.01, progress.fraction)));
  const minutes = Math.floor(remaining / 60);
  const seconds = remaining % 60;
  return minutes > 0 ? `${minutes}:${String(seconds).padStart(2, "0")}` : `${seconds}s`;
};
export interface ArrangementFileEntriesV2Props {
  busy?: boolean;
  onExportMidi: () => void;
  onExportAls: () => void;
  onExportMusicXml?: () => void;
  onExportLogic?: () => void;
  onExportGroove: () => void;
  onExportWav: () => void;
  onExportMp3: () => void;
  onExportStems: () => void;
  onImportFile: (file: File) => void;
  exportingKind?: string;
  exportProgress?: { fraction: number; elapsedSec: number };
  exportStopping?: boolean;
  onCancelExport?: () => void;
}
const BUTTON = "h-11 shrink-0 rounded border border-[rgb(var(--d-line))] px-2 text-xs text-text disabled:opacity-50 flex items-center gap-1";
const ITEM = "w-full flex items-center gap-2 px-2.5 py-2 text-left rounded-lg text-text-sub hover:text-text hover:bg-[#1a1d26] transition-colors";
export const ArrangementFileEntriesV2 = memo(function ArrangementFileEntriesV2({
  busy = false,
  onExportMidi,
  onExportAls,
  onExportMusicXml,
  onExportLogic,
  onExportGroove,
  onExportWav,
  onExportMp3,
  onExportStems,
onImportFile,
  exportingKind,
  exportProgress,
  exportStopping = false,
  onCancelExport,}: ArrangementFileEntriesV2Props) {
  const { t } = useLanguage();
  const [exportOpen, setExportOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const importRef = useRef<HTMLInputElement | null>(null);
  useEffect(() => {
    if (!exportOpen) return;
    const handleClickOutside = (event: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(event.target as Node)) setExportOpen(false);
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setExportOpen(false);
    };
    window.addEventListener("pointerdown", handleClickOutside);
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      window.removeEventListener("pointerdown", handleClickOutside);
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [exportOpen]);
  const run = (action: () => void) => () => {
    action();
    setExportOpen(false);
  };
  return (
    <span data-testid="arrangement-file-entries" className="relative ml-auto flex shrink-0 items-center gap-1">
      {(exportingKind !== undefined || exportStopping) && (
        <span data-testid="arrangement-export-progress" className="font-mono text-[10px] uppercase tracking-widest text-text-sub">
          {/**
            * ⭐ **Said rather than simulated** (finding L01): the cancel abandons the result, not the render, so until the
            * run's `finally` the interface says it is still stopping. The percentage is gone with the abandoned result —
            * a moving number would suggest the work is the thing being wound down.
            */}
          {exportStopping
            ? t("arrangement_export_stopping")
            : exportProgress !== undefined && exportProgress.fraction < 0.03
              ? t("arrangement_export_preparing")
              : t("arrangement_exporting")}
          {!exportStopping && exportProgress !== undefined && exportProgress.fraction >= 0.03
            ? ` ${Math.round(exportProgress.fraction * 100)}% · ${t("arrangement_export_eta", { time: remainingLabel(exportProgress) })}`
            : ""}
        </span>
      )}
      {exportingKind !== undefined && !exportStopping && onCancelExport !== undefined && (
        <button type="button" data-testid="arrangement-export-cancel" onClick={onCancelExport} className="h-11 shrink-0 rounded border border-[rgb(var(--d-line))] px-2 text-xs text-text hover:text-accent">
          {t("arrangement_export_cancel")}
        </button>
      )}
      <div className="relative" ref={menuRef}>
        <button
          type="button"
          data-testid="arrangement-export-menu"
          onClick={() => setExportOpen((previous) => !previous)}
          disabled={busy}
          className={BUTTON}
          title={t("toolbar_export_menu")}
          aria-label={t("toolbar_export_menu")}
          aria-haspopup="true"
          aria-expanded={exportOpen}
        >
          {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin text-accent" /> : <Download className="h-3.5 w-3.5" />}
          <span>{t("toolbar_export_menu")}</span>
          <ChevronDown className={`h-3 w-3 transition-transform ${exportOpen ? "rotate-180" : ""}`} />
        </button>
        {exportOpen && (
          <div
            data-testid="arrangement-export-items"
            className="absolute right-0 top-full z-50 mt-1.5 w-56 max-w-[calc(100vw-2rem)] divide-y divide-line/40 rounded-xl border border-line-strong bg-panel py-1 font-['JetBrains_Mono'] text-xs shadow-[0_16px_36px_rgba(0,0,0,0.9)]"
          >
            <div className="space-y-0.5 p-1">
              <button type="button" data-testid="arrangement-export-midi" onClick={run(onExportMidi)} className={ITEM}>
                <Download className="h-3.5 w-3.5 shrink-0 text-accent" />
                <div className="flex flex-col">
                  <span className="font-medium text-text">{t("toolbar_export_midi")}</span>
                  <span className="text-[10px] text-text-dim">{t("arrangement_export_hint_midi")}</span>
                </div>
              </button>
              <button type="button" data-testid="arrangement-export-als" onClick={run(onExportAls)} className={ITEM}>
                <Layers className="h-3.5 w-3.5 shrink-0 text-[#fbbf24]" />
                <div className="flex flex-col">
                  <span className="font-medium text-text">{t("toolbar_export_als")}</span>
                  <span className="text-[10px] text-text-dim">{t("arrangement_export_hint_als")}</span>
                </div>
              </button>
              {onExportMusicXml && (
              <button type="button" data-testid="arrangement-export-musicxml" onClick={run(onExportMusicXml)} className={ITEM}>
                <FileText className="h-3.5 w-3.5 shrink-0 text-[#34d399]" />
                <div className="flex flex-col">
                  <span className="font-medium text-text">{t("toolbar_export_musicxml")}</span>
                  <span className="text-[10px] text-text-dim">{t("arrangement_export_hint_musicxml")}</span>
                </div>
              </button>
              )}
              {onExportLogic && (
              <button type="button" data-testid="arrangement-export-logic" onClick={run(onExportLogic)} className={ITEM}>
                <AudioLines className="h-3.5 w-3.5 shrink-0 text-[#f472b6]" />
                <div className="flex flex-col">
                  <span className="font-medium text-text">{t("toolbar_export_logic")}</span>
                  <span className="text-[10px] text-text-dim">{t("arrangement_export_hint_logic")}</span>
                </div>
              </button>
              )}
              <button type="button" data-testid="arrangement-export-groove" onClick={run(onExportGroove)} className={ITEM}>
                <FolderKanban className="h-3.5 w-3.5 shrink-0 text-accent" />
                <div className="flex flex-col">
                  <span className="font-medium text-text">{t("toolbar_export_groove")}</span>
                  <span className="text-[10px] text-text-dim">{t("arrangement_export_hint_groove")}</span>
                </div>
              </button>
            </div>
            <div className="space-y-0.5 p-1">
              <button type="button" data-testid="arrangement-export-wav" onClick={run(onExportWav)} className={ITEM}>
                <FileAudio className="h-3.5 w-3.5 shrink-0 text-[#38bdf8]" />
                <div className="flex flex-col">
                  <span className="font-medium text-text">{t("toolbar_export_wav")}</span>
                  <span className="text-[10px] text-text-dim">{t("arrangement_export_hint_wav")}</span>
                </div>
              </button>
              <button type="button" data-testid="arrangement-export-mp3" onClick={run(onExportMp3)} className={ITEM}>
                <FileAudio className="h-3.5 w-3.5 shrink-0 text-[#a78bfa]" />
                <div className="flex flex-col">
                  <span className="font-medium text-text">{t("toolbar_export_mp3")}</span>
                  <span className="text-[10px] text-text-dim">{t("arrangement_export_hint_mp3")}</span>
                </div>
              </button>
              <button type="button" data-testid="arrangement-export-stems" onClick={run(onExportStems)} className={ITEM}>
                <Package className="h-3.5 w-3.5 shrink-0 text-[#a78bfa]" />
                <div className="flex flex-col">
                  <span className="font-medium text-text">{t("toolbar_export_stems")}</span>
                  <span className="text-[10px] text-text-dim">{t("arrangement_export_hint_stems")}</span>
                </div>
              </button>
            </div>
          </div>
        )}
      </div>
      {/*
        The hidden input, cleared after every pick — `Toolbar.tsx`'s Import does the same, and for a reason: without it a
        second pick of the *same* file fires no `change` event, so an import that failed once cannot be retried.
      */}
      <input
        ref={importRef}
        data-testid="arrangement-import-input"
        type="file"
        accept=".mid,.midi,.groove,.json"
        className="hidden"
        onChange={(event) => {
          const file = event.target.files?.[0];
          if (file) onImportFile(file);
          event.target.value = "";
        }}
      />
      <button type="button" data-testid="arrangement-import" onClick={() => importRef.current?.click()} disabled={busy} className={BUTTON} title={t("arrangement_import_title")} aria-label={t("arrangement_import_title")}>
        <Upload className="h-3.5 w-3.5" />
        <span>{t("arrangement_import_label")}</span>
      </button>
    </span>
  );
});
