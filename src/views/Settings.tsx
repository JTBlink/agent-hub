import { lazy } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { PermissionSettings } from "../components/settings/PermissionSettings";
import { HostsSettings } from "../components/settings/HostsSettings";
import { ArrowLeft, Settings2 } from "lucide-react";
import { useTranslation } from "react-i18next";
import { useApp } from "../context/AppContext";
import { SettingsTabs } from "../components/settings/SettingsTabs";
import {
  configurableSettingsSections,
  resolveSettingsSection,
} from "../components/settings/settingsSections";
import { AgentsSettings } from "../components/settings/AgentsSettings";
import { SkillsSettings } from "../components/settings/SkillsSettings";
import { AppearanceSettings } from "../components/settings/AppearanceSettings";
import { cloudSyncEnabled, BackupSettings } from "@app/cloud-sync";
import { NetworkSettings } from "../components/settings/NetworkSettings";
import { GitlabCliSettings } from "../components/settings/GitlabCliSettings";
import { gitlabEnabled } from "@app/platforms";
import { AboutSettings } from "../components/settings/AboutSettings";
import { AppDataDirectorySetting } from "../components/settings/AppDataDirectorySetting";
import { SettingsAlerts } from "../components/settings/SettingsAlerts";
import { useSettingsDiagnostics } from "../components/settings/useSettingsDiagnostics";
import { FeatureSettings } from "../components/settings/FeatureSettings";
import { featureModules } from "@app/features";
import { LogsSettings } from "../components/settings/LogsSettings";

const HerdrFeatureSettings = featureModules.find(
  ({ id }) => id === "herdr",
)?.settings;
const PreviewFeatureSettings = lazy(async () => ({
  default: (
    await import("../features/preview/components/PreviewFeatureSettings")
  ).PreviewFeatureSettings,
}));
const TerminalToolbarSettings = lazy(async () => ({
  default: (await import("../components/settings/TerminalToolbarSettings"))
    .TerminalToolbarSettings,
}));

export function Settings() {
  const { t } = useTranslation();
  const { hash, state } = useLocation();
  const navigate = useNavigate();
  const returnToEditor =
    state &&
    typeof state === "object" &&
    "automationSettingsReturn" in state &&
    state.automationSettingsReturn === true;
  const { tools } = useApp();
  const diagnostics = useSettingsDiagnostics();
  const { tab, detail } = resolveSettingsSection(hash);
  const activePanel = detail ?? tab;
  const panels = {
    agents: <AgentsSettings />,
    skills: <SkillsSettings />,
    appearance: <AppearanceSettings />,
    backup: cloudSyncEnabled ? <BackupSettings /> : undefined,
    network: (
      <>
        <NetworkSettings />
        {gitlabEnabled && <GitlabCliSettings />}
      </>
    ),
    hosts: <HostsSettings active={activePanel === "hosts"} />,
    permissions: <PermissionSettings active={activePanel === "permissions"} />,
    about: (
      <>
        <AboutSettings diagnostics={diagnostics} />
        <AppDataDirectorySetting />
      </>
    ),
    logs: activePanel === "logs" ? <LogsSettings /> : null,
    herdr: HerdrFeatureSettings ? (
      detail === "herdr" ? (
        <HerdrFeatureSettings />
      ) : null
    ) : undefined,
    preview: detail === "preview" ? <PreviewFeatureSettings /> : null,
    "terminal-toolbar":
      detail === "terminal-toolbar" ? <TerminalToolbarSettings /> : null,
  };
  return (
    <div className="flex min-h-0 w-full min-w-0 flex-1 flex-col">
      <header className="workbench-document-header shrink-0 mb-3">
        {returnToEditor && (
          <button
            type="button"
            className="app-button-ghost mb-2 text-sm"
            onClick={() => navigate(-1)}
          >
            <ArrowLeft className="h-4 w-4" />
            {t("automation.backToEditor")}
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
        {{
          ...panels,
          features:
            tab === "features" ? (
              <FeatureSettings
                sections={configurableSettingsSections(panels)}
                gitlabEnabled={gitlabEnabled}
              />
            ) : null,
        }}
      </SettingsTabs>
    </div>
  );
}
