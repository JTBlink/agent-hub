import { useTranslation } from "react-i18next";
import { ToggleSwitch } from "../../../components/ToggleSwitch";
import { SidebarSettingsPage } from "../../../components/SidebarSettingsPage";
import { useApp } from "../../../context/AppContext";
import { useAgentLaunchSettings } from "../../../hooks/useAgentLaunchSettings";
import { GlobalDefaultAgentField } from "../../../components/settings/GlobalDefaultAgentField";
import { useHerdrFollowProject } from "../hooks/useHerdrFollowProject";
import { HerdrCoreUpdates } from "./HerdrCoreUpdates";

/** Herdr preferences stay inside its sidebar, alongside session controls. */
export function HerdrSettingsPanel({
  onBack,
  follow,
  onCoreUpdated,
}: {
  onBack: () => void;
  follow: ReturnType<typeof useHerdrFollowProject>;
  onCoreUpdated: () => void;
}) {
  const { t } = useTranslation();
  return (
    <SidebarSettingsPage title={t("herdr.settings")} onBack={onBack}>
      <HerdrSettingsContent follow={follow} onCoreUpdated={onCoreUpdated} />
    </SidebarSettingsPage>
  );
}

export function HerdrFeatureSettings() {
  const follow = useHerdrFollowProject();
  return (
    <div className="app-panel p-4">
      <HerdrSettingsContent follow={follow} />
    </div>
  );
}

function HerdrSettingsContent({
  follow,
  onCoreUpdated,
}: {
  follow: ReturnType<typeof useHerdrFollowProject>;
  onCoreUpdated?: () => void;
}) {
  const { t } = useTranslation();
  const { tools } = useApp();
  const launch = useAgentLaunchSettings();
  return (
    <>
      <div className="flex items-start gap-3">
        <div className="min-w-0 flex-1">
          <p className="text-xs font-medium text-primary">
            {t("herdr.followProject")}
          </p>
          <p className="mt-1 text-xs leading-relaxed text-muted">
            {t("herdr.followProjectHelp")}
          </p>
        </div>
        <ToggleSwitch
          checked={follow.enabled}
          disabled={!follow.ready}
          loading={follow.saving}
          title={t("herdr.followProject")}
          onChange={() => void follow.change(!follow.enabled)}
        />
      </div>
      {follow.error && (
        <p role="alert" className="mt-3 text-xs text-danger">
          {t("herdr.settingsFailed")}
        </p>
      )}
      <div className="mt-4 border-t border-border-subtle pt-4">
        <GlobalDefaultAgentField tools={tools} controller={launch} />
      </div>
      <HerdrCoreUpdates onUpdated={onCoreUpdated} />
    </>
  );
}
