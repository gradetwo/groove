import React, { useCallback, useEffect, useRef, useState } from "react";
import { initIosAudioUnlock } from "../audio/iosAudioUnlock";
import { getActiveAudioEngine } from "../audio/activeEngine";
import { useLanguage } from "../i18n/LanguageContext";
import { APP_VERSION } from "../version";
export const AUDIO_STARTED_KEY = "groove_audio_started";
export function audioGateCompleted(): boolean {
  try {
    return localStorage.getItem(AUDIO_STARTED_KEY) === "1";
  } catch {
    return false;
  }
}
export interface AudioStartGateProps { children: React.ReactNode; onStart?: () => Promise<void>; }
export function AudioStartGate({ children, onStart }: AudioStartGateProps) {
  const { t } = useLanguage();
  const [open, setOpen] = useState(() => !audioGateCompleted());
  const [busy, setBusy] = useState(false);
  const [slow, setSlow] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const errorRef = useRef<string | null>(null);
  const startButtonRef = useRef<HTMLButtonElement | null>(null);
  useEffect(() => {
    if (!busy) {
      setSlow(false);
      return;
    }
    const timer = setTimeout(() => setSlow(true), 2500);
    return () => clearTimeout(timer);
  }, [busy]);
  useEffect(() => {
    if (!open) return;
    startButtonRef.current?.focus();
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      setOpen(false);
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [open]);
  const start = useCallback(async () => {
    setBusy(true);
    setError(null);
    errorRef.current = null;
    try {
      getActiveAudioEngine()?.primeAudioContext();
      initIosAudioUnlock().unlock();
    } catch {
      /* an unlocker that cannot run is not a reason to refuse the app */
    }
    try {
      if (onStart) {
        await onStart();
      } else {
        const engine = getActiveAudioEngine();
        const [live, offline] = await Promise.all([
          engine?.probeLiveGs1().catch(() => undefined),
          import("../audio/gs1/gs1OfflineCapability").then((m) => m.ensureOfflineGs1Capability()).catch(() => undefined),
        ]);
        void live;
        void offline;
      }
      try {
        localStorage.setItem(AUDIO_STARTED_KEY, "1");
      } catch {
        /* private mode: the gate simply shows again next time */
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      errorRef.current = message;
      setError(message);
      // eslint-disable-next-line no-console
      console.warn("[audio-start] the gate could not finish its work:", error);
    } finally {
      setBusy(false);
      if (!errorRef.current) setOpen(false);
    }
  }, [onStart]);
  if (!open) return <>{children}</>;
  const environment =
    typeof navigator === "undefined"
      ? `v${APP_VERSION}`
      : `v${APP_VERSION} · ${typeof AudioContext === "undefined" ? "no AudioContext" : "AudioContext ok"}`;
  const phoneRoute = typeof window !== "undefined" && /^\/m(\/|$)/.test(window.location.pathname);
  return (
    <>
      {children}
      <div
        data-testid="audio-start-gate"
        role="dialog"
        aria-modal="true"
        aria-label={t("audio_gate_label")}
        className={`gate-overlay${phoneRoute ? " gate-overlay--phone" : ""}`}
        onClick={() => setOpen(false)}
      >
        <div className="gate-card" onClick={(event) => event.stopPropagation()}>
          <div className="gate-brand">
            <svg className="gate-logo" width="46" height="46" viewBox="0 0 24 24" fill="none" aria-hidden="true">
              <circle cx="12" cy="12" r="10.5" stroke="currentColor" strokeOpacity="0.35" />
              <path d="M3.5 12 Q6.5 4.5 12 12 T20.5 12" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
            </svg>
            <div className="gate-name">
              GROOVE <b>LAB</b>
            </div>
            <div className="gate-sub">{environment}</div>
          </div>
          <button type="button" ref={startButtonRef} data-testid="audio-start-button" onClick={() => void start()} disabled={busy} className="gate-btn">
            {busy ? t("audio_gate_starting") : t("audio_gate_start")}
            {busy && slow && (
              <span data-testid="audio-gate-slow" className="block text-[10px] font-normal opacity-80">{t("audio_gate_still_starting")}</span>
            )}
          </button>
          {error ? (
            <div className="gate-error" data-testid="audio-start-error" role="alert">
              <b>{t("audio_gate_failed")}</b>
              <p>{error}</p>
              <button type="button" className="gate-retry" data-testid="audio-start-retry" onClick={() => void start()} disabled={busy}>{t("retry")}</button>
            </div>
          ) : null}
        </div>
      </div>
    </>
  );
}
