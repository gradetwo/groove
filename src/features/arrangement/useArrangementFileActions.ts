import { useCallback, useState, useRef } from "react";
import { arrangementNoteCount } from "../../data/arrangementToLogic";
import { logicFileFor } from "./arrangementFiles";
import type { ArrangementV2, NoteEvent } from "../../types/arrangementV2";
import { useLanguage } from "../../i18n/LanguageContext";
import { announcer } from "../../platform/announcer";
import {
  alsFileFor,
  arrangementFileKind,
  describeError,
  downloadProducedFile,
  grooveFileFor,
  importArrangementFile,
  midiFileFor,
  mp3FileFor,
  musicXmlFileFor,
  placeMidiIntoArrangement,
  placeMusicXmlIntoArrangement,
  readMidiForImport,
  readMusicXmlForImport,
  stemsFileFor,
  wavFileFor,
  type ArrangementImportOutcome,
  type ProducedAudio,
  type ReadMidiImport,
  type ReadMusicXmlImport,
} from "./arrangementFiles";
export interface UseArrangementFileActionsOptions {
  arrangement: ArrangementV2;
  onArrangement: (next: ArrangementV2) => void;
  scoreNotes: readonly NoteEvent[];
  scoreBars: number;
  scoreTitle?: string;
  currentSong?: () => { chain: string[]; sections: unknown[] } | undefined;
}
export interface UseArrangementFileActionsResult {
  report?: string;
  busy: boolean;
  exportingKind?: string;
  exportProgress?: { fraction: number; elapsedSec: number };
  exportStopping: boolean;
  cancelExport: () => void;
  exportMidi: () => void;
  exportAls: () => void;
  exportGroove: () => void;
  exportWav: () => void;
  exportMp3: () => void;
  exportStems: () => void;
  exportMusicXml: () => void;
  exportLogic: () => void;
  importFile: (file: File) => void;
  importMusicXml: (file: File) => void;
  pendingMapping?: PendingImportMapping;
  confirmMapping: (instruments: Record<number, string>) => void;
  skipMapping: () => void;
}
export interface PendingImportMapping { filename: string; parts: Array<{ name: string; notes: number }>; }
type PendingImport = { kind: "midi"; read: ReadMidiImport } | { kind: "musicxml"; read: ReadMusicXmlImport };
function unnamedParts(parts: ReadonlyArray<{ name: string; notes: readonly unknown[] }>, instruments?: Record<number, string>): string[] {
  return parts.filter((part, index) => part.notes.length > 0 && (instruments?.[index] ?? "") === "").map((part) => part.name);
}
export function useArrangementFileActions({
  arrangement,
  onArrangement,
  scoreNotes,
  scoreBars,
  scoreTitle,
  currentSong,
}: UseArrangementFileActionsOptions): UseArrangementFileActionsResult {
  const { t } = useLanguage();
  const [report, setReport] = useState<string | undefined>(undefined);
  const [busy, setBusy] = useState(false);
  const [exportingKind, setExportingKind] = useState<string | undefined>(undefined);
  const [exportProgress, setExportProgress] = useState<{ fraction: number; elapsedSec: number } | undefined>(undefined);
  const [exportStopping, setExportStopping] = useState(false);
  const runIdRef = useRef(0);
  const cancelledRunRef = useRef<number | undefined>(undefined);
  const [pending, setPending] = useState<PendingImport | undefined>(undefined);
  const say = useCallback((message: string) => {
    setReport(message);
    announcer.announce(message);
  }, []);
  const problemsTail = useCallback(
    (problems: readonly string[]) =>
      problems.length === 0 ? "" : ` · ${t("arrangement_file_problems", { count: problems.length, detail: problems.slice(0, 3).join("; ") })}`,
    [t]
  );
  const audioReport = useCallback(
    (result: ProducedAudio) => {
      if (result.workletsUnavailable) return t("export_wav_no_worklets", { filename: result.filename });
      if (result.gs1HostFailures > 0) return t("export_wav_degraded_gs1", { filename: result.filename, count: result.gs1HostFailures });
      if (result.limiterKind === "fallback") return t("export_wav_degraded_limiter", { filename: result.filename });
      if (result.kind === "mp3") return t("export_mp3_done", { filename: result.filename, kbps: result.bitrateKbps ?? 192 });
      if (result.kind === "aac") return `已导出 AAC: ${result.filename} ✓ (${result.bitrateKbps ?? 192} kbps)`;
      if (result.kind === "opus") return `已导出 Opus: ${result.filename} ✓ (${result.bitrateKbps ?? 192} kbps)`;
      if (result.kind === "stems") return t("export_stems_done", { filename: result.filename });
      return t("export_wav_done", { filename: result.filename });
    },
    [t]
  );
  const reportImport = useCallback(
    (outcome: ArrangementImportOutcome, unnamed: readonly string[] = []) => {
      if (!outcome.ok) {
        say(t("arrangement_import_failed", { error: outcome.reason }));
        return;
      }
      onArrangement(outcome.arrangement);
      const unassigned =
        unnamed.length === 0
          ? ""
          : ` · ${t("arrangement_import_unassigned", { count: unnamed.length, names: unnamed.slice(0, 3).join(", ") })}`;
      const mapped = outcome.mapped === undefined ? "" : ` · ${t("arrangement_import_mapped", { count: outcome.mapped })}`;
      say(
        `${t("arrangement_import_done", { filename: outcome.filename, tracks: outcome.tracks, notes: outcome.notes })}${problemsTail(outcome.problems)}${mapped}${unassigned}`
      );
    },
    [onArrangement, problemsTail, say, t]
  );
  const exportMidi = useCallback(() => {
    try {
      const file = midiFileFor(arrangement);
      downloadProducedFile(file);
      const summary = t("arrangement_export_summary", { tracks: file.tracks, notes: file.notes });
      say(`${t("export_midi_done", { name: file.filename.replace(/\.mid$/, "") })} · ${summary}${problemsTail(file.problems)}`);
    } catch (error) {
      say(t("arrangement_export_failed", { error: describeError(error) }));
    }
  }, [arrangement, problemsTail, say, t]);
  const run = useCallback(
    async (kind: string, work: () => Promise<{ report: string; file?: { filename: string; blob: Blob } }>) => {
      setBusy(true);
      const myRun = (runIdRef.current += 1);
      setExportingKind(kind);
      try {
        const result = await work();
        if (runIdRef.current !== myRun) return;
        if (result.file) downloadProducedFile(result.file);
        say(result.report);
      } catch (error) {
        say(t("arrangement_export_failed", { error: describeError(error) }));
      } finally {
        setBusy(false);
        if (runIdRef.current === myRun || cancelledRunRef.current === myRun) {
          setExportingKind(undefined);
          setExportProgress(undefined);
        }
        if (cancelledRunRef.current === myRun) {
          cancelledRunRef.current = undefined;
          setExportStopping(false);
        }
      }
    },
    [say, t]
  );
  const exportAls = useCallback(() => {
    void run("export", async () => {
      const file = await alsFileFor(arrangement);
      return { file, report: t("export_als_done", { filename: file.filename }) };
    });
  }, [arrangement, run, t]);
  const exportGroove = useCallback(() => {
    void run("export", async () => {
      const file = await grooveFileFor(arrangement, undefined, currentSong?.());
      return { file, report: t("export_groove_done", { name: file.name }) };
    });
  }, [arrangement, run, t]);
  const exportWav = useCallback(() => {
    void run("export", async () => {
      const file = await wavFileFor(arrangement, (fraction, elapsedSec) => setExportProgress({ fraction, elapsedSec }));
      return { file, report: audioReport(file) };
    });
  }, [arrangement, audioReport, run]);
  const exportMp3 = useCallback(() => {
    void run("export", async () => {
      const file = await mp3FileFor(arrangement);
      return { file, report: audioReport(file) };
    });
  }, [arrangement, audioReport, run]);
  const exportStems = useCallback(() => {
    void run("export", async () => {
      const file = await stemsFileFor(arrangement);
      return { file, report: audioReport(file) };
    });
  }, [arrangement, audioReport, run]);
  const exportMusicXml = useCallback(() => {
    if (scoreNotes.length === 0) {
      say(t("arrangement_musicxml_empty"));
      return;
    }
    void run("export", async () => {
      const file = await musicXmlFileFor(scoreNotes, scoreBars, {
        ...(scoreTitle === undefined ? {} : { title: scoreTitle }),
        ...(arrangement.timeSignature === undefined ? {} : { timeSignature: arrangement.timeSignature }),
        ...(arrangement.bpm === undefined ? {} : { tempoBpm: arrangement.bpm }),
      });
      return { file, report: t("arrangement_musicxml_export_done", { filename: file.filename, notes: file.notes }) };
    });
  }, [arrangement.bpm, arrangement.timeSignature, run, say, scoreBars, scoreNotes, scoreTitle, t]);
  const exportLogic = useCallback(() => {
    const totalNotes = arrangementNoteCount(arrangement);
    if (totalNotes === 0) {
      say(t("arrangement_logic_empty"));
      return;
    }
    void run("export", async () => {
      const file = logicFileFor(arrangement);
      return { file, report: t("arrangement_logic_export_done", { filename: file.filename, notes: file.notes }) };
    });
  }, [arrangement, run, say, t]);
  const importFile = useCallback(
    (file: File) => {
      if (arrangementFileKind(file.name) === "midi") {
        void (async () => {
          setBusy(true);
          try {
            const read = await readMidiForImport(file);
            if (!read.ok) {
              say(t("arrangement_import_failed", { error: read.reason }));
              return;
            }
            const withNotes = read.read.imported.parts.filter((part) => part.notes.length > 0).length;
            if (withNotes > 1) {
              setPending({ kind: "midi", read: read.read });
              return;
            }
            reportImport(placeMidiIntoArrangement(arrangement, read.read), unnamedParts(read.read.imported.parts));
          } finally {
            setBusy(false);
          }
        })();
        return;
      }
      void (async () => {
        setBusy(true);
        try {
          reportImport(await importArrangementFile(arrangement, file));
        } finally {
          setBusy(false);
        }
      })();
    },
    [arrangement, reportImport, say, t]
  );
  const placePending = useCallback(
    (read: PendingImport, instruments?: Record<number, string>): ArrangementImportOutcome =>
      read.kind === "midi"
        ? placeMidiIntoArrangement(arrangement, read.read, instruments)
        : placeMusicXmlIntoArrangement(arrangement, read.read, instruments),
    [arrangement]
  );
  const confirmMapping = useCallback(
    (instruments: Record<number, string>) => {
      const read = pending;
      if (!read) return;
      setPending(undefined);
      reportImport(placePending(read, instruments), unnamedParts(read.read.imported.parts, instruments));
    },
    [pending, placePending, reportImport]
  );
  const skipMapping = useCallback(() => {
    const read = pending;
    if (!read) return;
    setPending(undefined);
    reportImport(placePending(read), unnamedParts(read.read.imported.parts));
  }, [pending, placePending, reportImport]);
  const importMusicXml = useCallback(
    (file: File) => {
      void (async () => {
        setBusy(true);
        try {
          const read = await readMusicXmlForImport(file);
          if (!read.ok) {
            say(t("arrangement_import_failed", { error: read.reason }));
            return;
          }
          const withNotes = read.read.imported.parts.filter((part) => part.notes.length > 0).length;
          if (withNotes > 1) {
            setPending({ kind: "musicxml", read: read.read });
            return;
          }
          reportImport(placeMusicXmlIntoArrangement(arrangement, read.read), unnamedParts(read.read.imported.parts));
        } finally {
          setBusy(false);
        }
      })();
    },
    [arrangement, reportImport, say, t]
  );
  const pendingMapping: PendingImportMapping | undefined =
    pending === undefined
      ? undefined
      : {
          filename: pending.read.filename,
          parts: pending.read.imported.parts.map((part) => ({ name: part.name, notes: part.notes.length })),
        };
  const cancelExport = useCallback(() => {
    cancelledRunRef.current = runIdRef.current;
    runIdRef.current += 1;
    setExportProgress(undefined);
    setExportStopping(true);
  }, []);
  return {
    report,
    exportingKind,
    exportProgress,
    exportStopping,
    cancelExport,
    busy,
    exportMidi,
    exportAls,
    exportGroove,
    exportWav,
    exportMp3,
    exportStems,
    exportMusicXml,
    exportLogic,
    importFile,
    importMusicXml,
    ...(pendingMapping === undefined ? {} : { pendingMapping }),
    confirmMapping,
    skipMapping,
  };
}
