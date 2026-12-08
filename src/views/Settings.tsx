import { useLocation, useNavigate } from "react-router-dom";
import { ArrowLeft, Settings2 } from "lucide-react";
import { useTranslation } from "react-i18next";
import { useApp } from "../context/AppContext";
import { SettingsTabs } from "../components/settings/SettingsTabs";
import { resolveSettingsTab } from "../components/settings/settingsSections";
import { SettingsAlerts } from "../components/settings/SettingsAlerts";
import { useSettingsPanels } from "../components/settings/useSettingsPanels";

export function Settings() {
  const { t } = useTranslation();
  const { hash, state } = useLocation();
  const navigate = useNavigate();
  const returnToEditor =
    state &&
    typeof state === "object" &&
    "automationSettingsReturn" in state &&
    state.automationSettingsReturn === true;
  const returnToToolbar =
    state &&
    typeof state === "object" &&
    "terminalToolbarSettingsReturn" in state &&
    state.terminalToolbarSettingsReturn === true;
  const { tools } = useApp();
  const { panels, diagnostics } = useSettingsPanels(resolveSettingsTab(hash));
  return (
    <div className="flex min-h-0 w-full min-w-0 flex-1 flex-col">
      <header className="workbench-document-header shrink-0 mb-3">
        {(returnToEditor || returnToToolbar) && (
          <button
            type="button"
            className="app-button-ghost mb-2 text-sm"
            onClick={() => navigate(-1)}
          >
            <ArrowLeft className="h-4 w-4" />
            {t(
              returnToToolbar
                ? "terminalToolbar.backToToolbar"
                : "automation.backToEditor",
            )}
          </button>
        )}
        <h1 className="app-page-title flex items-center gap-2">
          <Settings2 className="h-4 w-4 text-accent" />
          {t("settings.title")}
        </h1>
        <p className="app-page-subtitle">{t("settings.subtitle")}</p>
      </header>
      <SettingsAlerts diagnostics={diagnostics} />
      <SettingsTabs agentCount={tools.filter((tool) => tool.installed).length}>
        {panels}
      </SettingsTabs>
    </div>
  );
}
