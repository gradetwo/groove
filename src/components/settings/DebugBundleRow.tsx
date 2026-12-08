import { useLanguage } from "../../i18n/LanguageContext";
import { collectWebDebugArchive, downloadArchive, webDebugBundleFileName } from "../../features/debug/webDebugBundle";
import { getRecentErrors } from "../../utils/telemetry";
export function DebugBundleRow() {
  const { t } = useLanguage();
  const download = async () => {
    const archive = await collectWebDebugArchive({
      errors: getRecentErrors().map((report) => JSON.stringify(report)),
    });
    downloadArchive(webDebugBundleFileName(new Date().toISOString()), archive.blob);
  };
  return (
    <div className="space-y-1">
      <button type="button" data-testid="settings-download-debug" onClick={download} className="rounded border border-[rgb(var(--d-line))] px-2 py-1 text-xs text-text">
        {t("settings_about_debug")}
      </button>
      <p className="text-[11px] text-text-sub leading-relaxed">{t("settings_about_debug_hint")}</p>
    </div>
  );
}
