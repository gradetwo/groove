import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { AudioEngine } from "../audio/AudioEngine";
import { getActiveAudioEngine, setActiveAudioEngine } from "../audio/activeEngine";
import { createArrangementPlayer } from "../audio/playerFromEngine";
import { appCatalogueRuntime } from "../data/sampleCatalogueRuntime";
import { useLanguage } from "../i18n/LanguageContext";
import { catalogueNoticeFor, describeRuntimeStatus } from "../data/sampleCatalogueStatus";
import { ArrangementViewV2 } from "../components/arrangement/ArrangementViewV2";
import { instrumentChoicesFromAssets } from "../components/arrangement/CatalogueRecordingPicker";
import type { InstrumentChoice } from "../components/arrangement/TrackListV2";
import { useAudioEngineInstance } from "../features/sequencer/hooks/useAudioEngineInstance";
import { useArrangementV2Project } from "../features/arrangement/arrangementStore";
import { installProbeHooks, uninstallProbeHooks } from "../platform/probeHooks";
import type { CaptureOutcome } from "../audio/captureTake";
export interface NewProjectViewProps {
  initialAutoPlay?: boolean;
  onClearInitialAutoPlay?: () => void;
  capture: () => Promise<CaptureOutcome>;
  arrangementId?: string;
  onOpenHelp?: (chapterId?: string) => void;
  onProjectNameChange?: (name: string | undefined) => void;
}
export function useNewProjectEngine(): { engine: AudioEngine | null; engineRef: React.MutableRefObject<AudioEngine | null> } {
  const { engineRef } = useAudioEngineInstance();
  const [engine, setEngine] = useState<AudioEngine | null>(null);
  useEffect(() => {
    const instance = engineRef.current;
    if (!instance) return;
    setActiveAudioEngine(instance);
    instance.primeAudioContext();
    setEngine(instance);
    const probeInstalled = installProbeHooks({ engine: instance });
    return () => {
      if (probeInstalled) uninstallProbeHooks();
      if (getActiveAudioEngine() === instance) setActiveAudioEngine(null);
      setEngine(null);
    };
  }, [engineRef]);
  return { engine, engineRef };
}
export function NewProjectView({ capture, onProjectNameChange, arrangementId, initialAutoPlay, onClearInitialAutoPlay , onOpenHelp}: NewProjectViewProps) {
  const { engine, engineRef } = useNewProjectEngine();
  const { t } = useLanguage();
  const [instruments, setInstruments] = useState<InstrumentChoice[]>([]);
  const store = useArrangementV2Project(arrangementId === undefined ? {} : { projectId: arrangementId, repoint: true });
  const notifyName = useRef(onProjectNameChange);
  notifyName.current = onProjectNameChange;
  const projectName = store.project?.name;
  useLayoutEffect(() => {
    notifyName.current?.(projectName);
  }, [projectName]);
  useEffect(
    () => () => {
      notifyName.current?.(undefined);
    },
    []
  );
  const [catalogueNotice, setCatalogueNotice] = useState<{ summary: string; detail: string[] } | null>(null);
  const loadCatalogue = useCallback(() => {
    return appCatalogueRuntime.load().then(({ assets }) => {
      setInstruments(instrumentChoicesFromAssets(assets));
      setCatalogueNotice(catalogueNoticeFor(describeRuntimeStatus(appCatalogueRuntime)));
    });
  }, []);
  useEffect(() => {
    let cancelled = false;
    void loadCatalogue().catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [loadCatalogue]);
  const player = useMemo(
    () => (engine ? createArrangementPlayer({ engine, loadCatalogue: () => appCatalogueRuntime.load() }) : undefined),
    [engine]
  );
  const setTransportLoopRange = useCallback(
    (range: [number, number] | null) => engine?.setLoopRange(range),
    [engine]
  );
  const seekTransport = useCallback((step: number) => engine?.seek(step), [engine]);
  if (store.loading) return null;
  return (
    <>
      {/**
        * ⭐ **The reason, where the instruments would be** (finding F10), with the failing address from `problems` and a
        * retry that calls the same load — the runtime reports failures rather than caching them, precisely so a retry can
        * work. It disappears as soon as the catalogue is readable.
        */}
      {catalogueNotice && (
        <div data-testid="catalogue-notice" className="mx-3 mt-3 rounded-lg border border-line bg-panel2/60 px-3 py-2 text-xs text-text-sub">
          <div className="flex items-center justify-between gap-3">
            <span>{catalogueNotice.summary}</span>
            <button
              type="button"
              data-testid="catalogue-retry"
              className="shrink-0 rounded border border-line px-2 py-1 text-[11px] text-text"
              onClick={() => {
                setCatalogueNotice(null);
                void loadCatalogue().catch(() => undefined);
              }}
            >
              {t("catalogue_retry")}
            </button>
          </div>
          {catalogueNotice.detail.map((line) => (
            <div key={line} className="mt-1 font-['JetBrains_Mono'] text-[10px] text-text-dim">{line}</div>
          ))}
        </div>
      )}
      {/**
        * ⭐ **The song travels with the arrangement** (third evaluation F09/§6): the store this route already owns is where
        * the sections and the chain live, so an export can carry the structure the person is working on.
        */}
      <ArrangementViewV2
      songId="new"
      player={player}
      engineRef={engineRef}
          onOpenHelp={onOpenHelp}
      {...(initialAutoPlay === undefined ? {} : { initialAutoPlay })}
      {...(onClearInitialAutoPlay === undefined ? {} : { onClearInitialAutoPlay })}
      capture={capture}
      instruments={instruments}
      {...(engine === null ? {} : { setTransportLoopRange, seekTransport })}
      {...(store.project === null ? {} : { initialArrangement: store.project.arrangement })}
      {...(store.loadProblem === null ? {} : { loadProblem: store.loadProblem })}
      onCreateProject={(name, arrangement) => {
        store.create(name, arrangement);
        notifyName.current?.(name.trim() || undefined);
      }}
      onArrangementChange={store.report}
      />
    </>
  );
}
