import { lazy } from "react";
import { PermissionSettings } from "./PermissionSettings";
import { HostsSettings } from "./HostsSettings";
import { AgentsSettings } from "./AgentsSettings";
import { SkillsSettings } from "./SkillsSettings";
import { AppearanceSettings } from "./AppearanceSettings";
import { cloudSyncEnabled, BackupSettings } from "@app/cloud-sync";
import { NetworkSettings } from "./NetworkSettings";
import { GitlabCliSettings } from "./GitlabCliSettings";
import { gitlabEnabled } from "@app/platforms";
import { AboutSettings } from "./AboutSettings";
import { AppDataDirectorySetting } from "./AppDataDirectorySetting";
import { useSettingsDiagnostics } from "./useSettingsDiagnostics";
import { featureModules } from "@app/features";
import { LogsSettings } from "./LogsSettings";
import type { SettingsPanel } from "./settingsSections";

const HerdrFeatureSettings = featureModules.find(
  ({ id }) => id === "herdr",
)?.settings;
const PreviewFeatureSettings = lazy(async () => ({
  default: (
    await import("../../features/preview/components/PreviewFeatureSettings")
  ).PreviewFeatureSettings,
}));
const TerminalToolbarSettings = lazy(async () => ({
  default: (await import("./TerminalToolbarSettings")).TerminalToolbarSettings,
}));

export function useSettingsPanels(activePanel?: SettingsPanel) {
  const diagnostics = useSettingsDiagnostics();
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
      activePanel === "herdr" ? (
        <HerdrFeatureSettings />
      ) : null
    ) : undefined,
    preview: activePanel === "preview" ? <PreviewFeatureSettings /> : null,
    "terminal-toolbar":
      activePanel === "terminal-toolbar" ? <TerminalToolbarSettings /> : null,
  };
  return { panels, diagnostics };
}
