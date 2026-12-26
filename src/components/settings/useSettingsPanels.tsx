import { useLocation } from "react-router-dom";
import { ShortcutSettings } from "../../features/quickShot/ShortcutSettings";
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
import { LogsSettings } from "./LogsSettings";
import type { SettingsTab } from "./settingsSections";

export function useSettingsPanels(activePanel?: SettingsTab) {
  const diagnostics = useSettingsDiagnostics();
  const location = useLocation();
  const panels = {
    agents: <AgentsSettings active={activePanel === "agents"} />,
    skills: <SkillsSettings />,
    appearance: <AppearanceSettings />,
    shortcuts: activePanel === "shortcuts" ? <ShortcutSettings /> : null,
    backup: cloudSyncEnabled ? <BackupSettings /> : undefined,
    network: (
      <>
        <NetworkSettings />
        {gitlabEnabled && <GitlabCliSettings />}
      </>
    ),
    hosts: <HostsSettings active={activePanel === "hosts"} />,
    permissions: (
      <PermissionSettings
        active={activePanel === "permissions"}
        screenCaptureRequest={
          location.state?.permission === "screen_capture"
            ? location.key
            : undefined
        }
      />
    ),
    about: (
      <>
        <AboutSettings diagnostics={diagnostics} />
        <AppDataDirectorySetting />
      </>
    ),
    logs: activePanel === "logs" ? <LogsSettings /> : null,
  };
  return { panels, diagnostics };
}
