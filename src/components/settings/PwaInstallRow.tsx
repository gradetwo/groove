import { useEffect, useState } from "react";
import { useLanguage } from "../../i18n/LanguageContext";
import { applyUpdate, promptInstallApp, subscribePwaStatus, type PwaStatus } from "../../utils/pwa";
export function PwaInstallRow() {
  const { t } = useLanguage();
  const [pwa, setPwa] = useState<PwaStatus>({ isInstalled: false, canInstall: false, isUpdateAvailable: false, offlineReady: false });
  useEffect(() => subscribePwaStatus(setPwa), []);
  const hintClass = "text-[11px] text-text-sub leading-relaxed";
  return (
    <>
      {pwa.canInstall && !pwa.isInstalled && (
        <div className="space-y-1">
          <button
            type="button"
            data-testid="settings-about-install"
            onClick={() => void promptInstallApp()}
            className="w-full px-3 py-2 rounded-lg text-xs font-bold border border-accent bg-accent/20 text-accent hover:bg-accent/30 transition-colors"
          >
            {t("settings_about_install")}
          </button>
          <p className={hintClass}>{t("settings_about_install_hint")}</p>
        </div>
      )}
      {pwa.isInstalled && (
        <div className="flex items-center justify-between text-xs">
          <span className="text-text-sub">{t("settings_about_install")}</span>
          <span className="font-mono text-text" data-testid="settings-about-installed">{t("settings_about_installed")}</span>
        </div>
      )}
      {pwa.isUpdateAvailable && (
        <div className="space-y-1">
          <p className={hintClass}>{t("settings_about_update_ready")}</p>
          <button
            type="button"
            data-testid="settings-about-apply-update"
            onClick={() => applyUpdate()}
            className="w-full px-3 py-2 rounded-lg text-xs font-bold border border-accent bg-accent/20 text-accent hover:bg-accent/30 transition-colors"
          >
            {t("settings_about_update_now")}
          </button>
        </div>
      )}
    </>
  );
}
