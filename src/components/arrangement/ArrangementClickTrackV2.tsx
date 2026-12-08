import React, { useEffect, useState } from "react";
import { useLanguage } from "../../i18n/LanguageContext";
import type { AudioEngine } from "../../audio/AudioEngine";
export interface ArrangementClickTrackV2Props { engineRef?: React.MutableRefObject<AudioEngine | null>; }
export const ArrangementClickTrackV2: React.FC<ArrangementClickTrackV2Props> = ({ engineRef }) => {
  const { t } = useLanguage();
    const [metronome, setMetronome] = useState(false);
    const [countIn, setCountIn] = useState(false);
  useEffect(() => {
      engineRef?.current?.setMetronome(metronome);
    }, [engineRef, metronome]);
    useEffect(() => {
      engineRef?.current?.setCountIn(countIn);
    }, [engineRef, countIn]);
  return (
    <>
              {/* Metronome and count-in: the click track, and the four beats before it. */}
              <button
                type="button"
                data-testid="arrangement-metronome"
                aria-label={t("arrangement_metronome")}
                title={t("arrangement_metronome")}
                aria-pressed={metronome}
                onClick={() => setMetronome((on) => !on)}
                className={`h-11 shrink-0 rounded border px-2 text-xs ${metronome ? "border-[rgb(var(--d-accent))] bg-[rgb(var(--d-accent))]/15 text-text" : "border-white/10 text-text-sub"}`}
              >
                🎵
              </button>
              <button
                type="button"
                data-testid="arrangement-count-in"
                aria-label={t("arrangement_count_in")}
                title={t("arrangement_count_in")}
                aria-pressed={countIn}
                onClick={() => setCountIn((on) => !on)}
                className={`h-11 shrink-0 rounded border px-2 text-xs ${countIn ? "border-[rgb(var(--d-accent))] bg-[rgb(var(--d-accent))]/15 text-text" : "border-white/10 text-text-sub"}`}
              >
                ⏱
              </button>
    </>
  );
};
