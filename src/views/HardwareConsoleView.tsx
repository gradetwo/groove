import React, { useEffect, useRef, useState } from "react";
import { Genre } from "../types/genre";
import { AudioEngine } from "../audio/AudioEngine";
import { useSequencerStore } from "../features/sequencer/useSequencerStore";
import { patternForExport } from "../data/songFlatten";
import { getDefaultDrumKitForGenre } from "../utils/trackUtils";
import { ConsolePanel } from "../components/console/ConsolePanel";
import { installProbeHooks, uninstallProbeHooks } from "../platform/probeHooks";
interface HardwareConsoleViewProps { selectedGenre?: Genre; onOpenStudio?: (genre: { id: string }) => void; onOpenHelp?: () => void; }
export const HardwareConsoleView: React.FC<HardwareConsoleViewProps> = ({
  selectedGenre: initialGenre,
  onOpenStudio,
  onOpenHelp,
}) => {
  const startingGenre = initialGenre as Genre;
  const store = useSequencerStore(startingGenre);
  const [engine, setEngine] = useState<AudioEngine | null>(null);
  useEffect(() => {
    const created = new AudioEngine();
    setEngine(created);
    return () => {
      created.destroy();
      setEngine(null);
    };
  }, []);
  const latest = useRef({ state: store.state, commit: store.commit });
  latest.current = { state: store.state, commit: store.commit };
  useEffect(() => {
    if (!engine) return;
    const installed = installProbeHooks({
      engine,
      readState: () => latest.current.state,
      commit: (action) => latest.current.commit(action as never),
      currentPattern: () => {
        const state = latest.current.state;
        try {
          const exported = patternForExport({ songMode: true, activeSlot: state.activeSlot, patterns: state.patterns, current: state.pattern, sections: state.sections ?? [], genreId: state.currentGenre?.id ?? "" } as never);
          return (exported as { pattern?: unknown } | undefined)?.pattern ?? state.pattern;
        } catch {
          return state.pattern;
        }
      },
    });
    return () => {
      if (installed) uninstallProbeHooks();
    };
  }, [engine]);
  if (!engine) {
    return <div data-testid="hardware-console-pending" className="min-h-[40vh]" aria-hidden="true" />;
  }
  return (
    <ConsolePanel
      engine={engine}
      store={store}
      drumKit={getDefaultDrumKitForGenre(store.state.currentGenre)}
      onOpenStudio={
        onOpenStudio ? () => onOpenStudio({ id: store.state.currentGenre.id }) : undefined
      }
      onOpenHelp={onOpenHelp}
    />
  );
};
