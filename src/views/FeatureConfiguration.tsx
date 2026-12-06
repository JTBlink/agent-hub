import { Suspense } from "react";
import { Link, useLocation } from "react-router-dom";
import { ArrowLeft } from "lucide-react";
import { useTranslation } from "react-i18next";
import { gitlabEnabled } from "@app/platforms";
import { FeatureSettings } from "../components/settings/FeatureSettings";
import {
  configurableSettingsSections,
  resolveConfigurableSettingsSection,
  settingsSectionLabel,
} from "../components/settings/settingsSections";
import { useSettingsPanels } from "../components/settings/useSettingsPanels";
import { featureSettingsPath } from "../lib/featureSettingsNavigation";

const panelClass = "min-h-0 min-w-0 flex-1 space-y-4 overflow-y-auto pb-4";

export function FeatureConfiguration() {
  const { t } = useTranslation();
  const { hash } = useLocation();
  const requested = resolveConfigurableSettingsSection(hash);
  const { panels } = useSettingsPanels(requested);
  const sections = configurableSettingsSections(panels);
  const detail =
    requested && sections.includes(requested) ? requested : undefined;
  return (
    <>
      <div className={panelClass} hidden={!!detail} data-feature-panel="index">
        <FeatureSettings sections={sections} gitlabEnabled={gitlabEnabled} />
      </div>
      {sections.map((section) => (
        <section
          key={section}
          className={panelClass}
          hidden={section !== detail}
          data-feature-panel={section}
        >
          {section === detail && (
            <header className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-border-subtle pb-2">
              <Link to={featureSettingsPath} className="app-button-ghost">
                <ArrowLeft size={15} aria-hidden="true" />
                {t("featureSettings.title")}
              </Link>
              <h1 className="text-sm font-semibold">
                {t(settingsSectionLabel(section))}
              </h1>
            </header>
          )}
          <Suspense
            fallback={
              <p className="text-sm text-muted" role="status">
                {t("common.loading")}
              </p>
            }
          >
            {panels[section]}
          </Suspense>
        </section>
      ))}
    </>
  );
}
