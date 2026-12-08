import { useLanguage } from "../../i18n/LanguageContext";
import type { SamplerLaneProgress } from "../../audio/samplerLanePrepare";
export interface SamplerLaneStatusProps { progress: SamplerLaneProgress | null; problems: readonly string[]; }
function SamplerLaneStatus({ progress, problems }: SamplerLaneStatusProps) {
  const { t } = useLanguage();
  const waiting = progress !== null && progress.total > 0;
  const percent = waiting && progress.total > 0 ? Math.round((progress.loaded / progress.total) * 100) : 0;
  return (
    <div className={waiting || problems.length > 0 ? "space-y-2" : "hidden"} data-testid="sampler-lane-status">
      {waiting && (
        <div role="status" aria-live="polite" data-testid="sampler-loading" className="flex items-center gap-3 px-4 py-3 rounded-2xl bg-[#0c0d11] border border-accent/40">
          <span className="w-2.5 h-2.5 rounded-full bg-accent animate-pulse shadow-[0_0_10px_#f5b73d]" />
          <span className="text-xs sm:text-sm font-bold text-[#f0ede6]">{t("detail_sampling_loading")}</span>
          <span className="ml-auto font-mono text-xs text-accent">{t("detail_sampling_progress", { loaded: progress.loaded, total: progress.total })}</span>
          <span className="w-24 h-1.5 rounded-full bg-neutral-800 overflow-hidden" aria-hidden="true">
            <span className="block h-full bg-accent transition-[width] duration-200" style={{ width: `${percent}%` }} />
          </span>
        </div>
      )}
      {problems.length > 0 && (
        <div role="alert" data-testid="sampler-problems" className="px-4 py-3 rounded-2xl bg-red-500/10 border border-red-500/40 space-y-1">
          <p className="text-xs font-bold text-red-300">{t("detail_sampling_problem")}</p>
          <ul className="space-y-0.5">
            {problems.map((problem) => (
              <li key={problem} className="font-mono text-[11px] text-red-200/90 break-all">{problem}</li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
