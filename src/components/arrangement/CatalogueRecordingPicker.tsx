import { useEffect, useMemo, useState } from "react";
import { InstrumentLibraryV2 } from "./InstrumentLibraryV2";
import { libraryOfAsset, type InstrumentChoice } from "./TrackListV2";
import { SAMPLED_ROLES, sampledAssetForLane } from "../../data/sampledInstruments";
import type { SampleAsset } from "../../data/sampleCatalogue";
import type { CatalogueStatus } from "../../data/sampleCatalogueStatus";
import { useSampledCoverage } from "../../hooks/useSampledCoverage";
import { notesOutsideCoverage, writtenNotesOf, writtenRange } from "../../features/sampledCoverage/sampledKeyCoverage";
import type { ProgramTextSource } from "../../features/sampledCoverage/programText";
import { describeCoverage, outsideRangeText, writtenRangeText } from "./coverageLabel";
import { useLanguage } from "../../i18n/LanguageContext";
import type { SequencerTrack } from "../../types/genre";
export function instrumentChoicesFromAssets(assets: readonly SampleAsset[]): InstrumentChoice[] {
  return assets
    .filter((asset) => asset.sfz)
    .map((asset) => ({
      assetId: asset.assetId,
      name: asset.name,
      library: libraryOfAsset(asset.assetId),
      ...(asset.category ? { category: asset.category } : {}),
      ...(asset.subcategory ? { subcategory: asset.subcategory } : {}),
    }));
}
export function laneAcceptsCatalogueRecording(role: string | undefined): boolean {
  const id = (role ?? "").trim().toLowerCase();
  return id === "audio" || SAMPLED_ROLES.includes(id);
}
export interface CatalogueRecordingPickerProps {
  trackName: string;
  role: string | undefined;
  assetId?: string;
  instruments: readonly InstrumentChoice[];
  status: CatalogueStatus;
  onChoose: (assetId: string | null) => void;
  assets?: readonly SampleAsset[];
  programText?: ProgramTextSource;
  lane?: SequencerTrack;
}
export function CatalogueRecordingPicker({
  trackName,
  role,
  assetId,
  instruments,
  status,
  onChoose,
  assets,
  programText,
  lane,
}: CatalogueRecordingPickerProps) {
  const { isZh } = useLanguage();
  const [open, setOpen] = useState(false);
  const coverageLookup = useSampledCoverage(assets ?? [], { ...(programText === undefined ? {} : { programText }) });
  const laneAssetId = lane ? sampledAssetForLane(lane) : undefined;
  const reportAssetId = laneAssetId ?? assetId;
  const written = useMemo(() => (lane ? writtenNotesOf(lane) : []), [lane]);
  const range = useMemo(() => writtenRange(written), [written]);
  const distinctPitches = useMemo(() => new Set(written.map((note) => note.pitch)).size, [written]);
  const reportAsset = assets?.find((candidate) => candidate.assetId === reportAssetId);
  const program = coverageLookup.programOf(reportAssetId);
  const outside = useMemo(
    () => (reportAsset?.sfz && program !== undefined ? notesOutsideCoverage(reportAsset, program, written) : undefined),
    [reportAsset, program, written]
  );
  useEffect(() => {
    coverageLookup.request(reportAssetId);
    // `assets` is a dependency because the catalogue arrives asynchronously: a request answered "not in this catalogue"
    // while it was still loading must be asked again once it is here, or the panel would stay failed for the session.
  }, [coverageLookup, reportAssetId, assets]);
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open]);
  if (!laneAcceptsCatalogueRecording(role)) return null;
  const offered = instruments.length > 0;
  const current = assetId === undefined ? undefined : instruments.find((instrument) => instrument.assetId === assetId);
  const currentLabel = current?.name ?? assetId;
  const label = isZh ? "录音" : "Recording";
  return (
    <aside
      data-testid="lane-recording"
      data-role={role}
      data-has-recording={assetId === undefined ? "false" : "true"}
      aria-label={`${trackName} ${label}`}
      className="fixed inset-x-0 top-[var(--app-header-h,0px)] z-[60] max-h-[calc(70dvh-var(--app-header-h,0px))] overflow-y-auto overscroll-contain rounded-b-2xl border-b border-line bg-panel p-2 shadow-2xl lg:inset-x-auto lg:right-0 lg:w-[360px] lg:max-h-[calc(100dvh-var(--app-header-h,0px))] lg:rounded-b-none lg:rounded-bl-2xl lg:border-b-0 lg:border-l lg:z-40"
    >
      <div className="flex items-center gap-2">
        <span className="shrink-0 font-['JetBrains_Mono'] text-[9px] uppercase tracking-[0.12em] text-text-dim">{label}</span>
        <span data-testid="lane-recording-track" className="min-w-0 flex-1 truncate text-[11px] text-text">{trackName}</span>
        {offered ? (
          <button
            type="button"
            data-testid="lane-recording-open"
            aria-expanded={open}
            onClick={() => setOpen(!open)}
            className="min-w-0 max-w-[60%] shrink-0 truncate rounded border border-line bg-panel2 px-2 py-1 text-[10px] text-text transition-colors hover:border-accent/50 hover:text-accent"
          >
            {currentLabel ?? (isZh ? "选一段录音…" : "Choose a recording…")}
          </button>
        ) : (
          <span data-testid="lane-recording-unavailable" role="status" className="min-w-0 flex-1 text-right text-[10px] text-text-dim">{status.summary}</span>
        )}
      </div>
      {/**
        * ⭐ **What the recording can sound, and what this lane writes — side by side, which is the one thing the census
        * found missing everywhere (成熟产品把覆盖显示在 mapping／zone 视图里，没有一个把"这条线写到哪"并排显示).**
        *
        * The reading is the engine's; before it answers the slot says **"尚未加载"**, never a number. Only rendered when
        * the caller handed in the catalogue (`assets`) — the address book a reading needs — so a surface without one
        * shows nothing rather than a guess.
        */}
      {assets !== undefined && reportAssetId !== undefined && (
        <div className="mt-1 space-y-0.5">
          <p data-testid="lane-recording-coverage" data-coverage-status={coverageLookup.statusOf(reportAssetId)} title={coverageLookup.reasonOf(reportAssetId)} className="text-[10px] text-text-dim">
            {isZh ? "该录音：" : "Recording: "}
            {describeCoverage(coverageLookup.statusOf(reportAssetId), coverageLookup.coverageOf(reportAssetId), isZh)}
          </p>
          {range && (
            <p data-testid="lane-written-range" className="text-[10px] text-text-dim">{writtenRangeText(range.first, range.last, written.length, distinctPitches, isZh)}</p>
          )}
          {outside !== undefined && outside.length > 0 && (
            <p data-testid="lane-range-report" role="status" className="text-[10px] text-[rgb(var(--d-warning))]">
              {outsideRangeText(outside.length, coverageLookup.coverageOf(reportAssetId), isZh)}
            </p>
          )}
        </div>
      )}
      {!offered && status.detail.length > 0 && (
        <ul data-testid="lane-recording-detail" className="mt-1 list-disc pl-4 text-[10px] text-text-dim">
          {status.detail.map((problem) => (
            <li key={problem}>{problem}</li>
          ))}
        </ul>
      )}
      {offered && currentLabel !== undefined && (
        <button
          type="button"
          data-testid="lane-recording-clear"
          onClick={() => {
            onChoose(null);
            setOpen(false);
          }}
          className="mt-1 w-full rounded border border-line bg-panel2 px-2 py-1 text-left text-[10px] text-text-sub transition-colors hover:border-accent/50 hover:text-accent"
        >
          {isZh
            ? `改回按乐器名解析（不再固定为 ${currentLabel}）`
            : `Use the track's instrument again (stop pinning ${currentLabel})`}
        </button>
      )}
      {offered && open && (
        <div
          className="mt-2"
          onKeyDown={(event) => {
            if (event.key !== "Escape") return;
            event.stopPropagation();
            setOpen(false);
          }}
        >
          <InstrumentLibraryV2
            instruments={instruments}
            {...(assetId === undefined ? {} : { currentAssetId: assetId })}
            {...(assets === undefined ? {} : { coverage: coverageLookup })}
            onChoose={(chosen) => {
              onChoose(chosen);
              setOpen(false);
            }}
          />
        </div>
      )}
    </aside>
  );
}
