import { Suspense, useContext, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { SidebarVisibilityContext } from "../../hooks/sidebarVisibility";
import { useTranslation } from "react-i18next";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { ArrowLeft } from "lucide-react";
import { cn } from "../../utils";
import { ResizableSidebar } from "../ResizableSidebar";

import {
  resolveSettingsSection,
  settingsSectionLabel,
  visibleSettingsPanels,
  type SettingsPanel,
  visibleSettingsTabs,
  type SettingsTab,
} from "./settingsSections";

export function SettingsTabs({
  agentCount,
  children,
}: {
  agentCount: number;
  children: Record<Exclude<SettingsTab, "features">, ReactNode> &
    Partial<Record<SettingsPanel, ReactNode>>;
}) {
  const { t } = useTranslation();
  const sidebarVisibility = useContext(SidebarVisibilityContext);
  const { hash } = useLocation();
  const navigate = useNavigate();
  const visibleTabs = visibleSettingsTabs(children);
  const requested = resolveSettingsSection(hash);
  const active = visibleTabs.includes(requested.tab) ? requested.tab : "agents";
  const detail =
    active === "features" &&
    requested.detail &&
    children[requested.detail] !== undefined
      ? requested.detail
      : undefined;
  const visiblePanel = detail ?? active;
  const sidebar = (
    <ResizableSidebar
      storageKey="agent-hub:settings-sidebar-width"
      label={t("settings.title")}
      reserveWidth={360}
      hidden={sidebarVisibility?.resourcePanelVisible}
      className="workbench-sidebar-panel mr-1"
    >
      <header className="app-sidebar-header flex h-9 items-center px-3">
        <h2 className="truncate text-xs font-semibold text-secondary">
          {t("settings.title")}
        </h2>
      </header>
      <div
        role="tablist"
        aria-orientation="vertical"
        aria-label={t("settings.title")}
        className="flex min-h-0 flex-1 flex-col gap-0.5 overflow-y-auto p-1.5"
      >
        {visibleTabs.map((tab) => (
          <button
            key={tab}
            type="button"
            id={`settings-tab-${tab}`}
            role="tab"
            aria-selected={tab === active}
            aria-controls={`settings-panel-${tab === active ? visiblePanel : tab}`}
            tabIndex={tab === active ? 0 : -1}
            onClick={() => {
              if (tab !== active || detail) navigate({ hash: `#${tab}` });
            }}
            onKeyDown={(event) => {
              const index = visibleTabs.indexOf(tab);
              const next =
                event.key === "ArrowDown"
                  ? (index + 1) % visibleTabs.length
                  : event.key === "ArrowUp"
                    ? (index + visibleTabs.length - 1) % visibleTabs.length
                    : event.key === "Home"
                      ? 0
                      : event.key === "End"
                        ? visibleTabs.length - 1
                        : null;
              if (next === null) return;
              event.preventDefault();
              navigate({ hash: `#${visibleTabs[next]}` });
              const buttons =
                event.currentTarget.parentElement?.querySelectorAll<HTMLButtonElement>(
                  '[role="tab"]',
                );
              buttons?.[next]?.focus();
            }}
            className={cn(
              "flex min-w-0 shrink-0 items-center gap-1.5 rounded-sm px-2 py-1 text-left text-sm leading-4 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent",
              tab === active
                ? "bg-surface-active font-medium text-primary"
                : "text-tertiary hover:bg-surface-hover hover:text-secondary",
            )}
          >
            <span
              className="min-w-0 flex-1 truncate"
              title={t(`settings.tabs.${tab}`)}
            >
              {t(`settings.tabs.${tab}`)}
            </span>
            {tab === "agents" && (
              <span className="rounded bg-surface-active px-1.5 py-0.5 text-xs tabular-nums">
                {agentCount}
              </span>
            )}
          </button>
        ))}
      </div>
    </ResizableSidebar>
  );
  return (
    <div className="flex min-h-0 min-w-0 flex-1 gap-4">
      {sidebarVisibility?.sidebarContainer
        ? createPortal(sidebar, sidebarVisibility.sidebarContainer)
        : sidebar}
      {visibleSettingsPanels(children).map((tab) => (
        <div
          key={tab}
          id={`settings-panel-${tab}`}
          role="tabpanel"
          aria-labelledby={`settings-tab-${visibleTabs.some((item) => item === tab) && tab !== detail ? tab : "features"}`}
          tabIndex={0}
          hidden={tab !== visiblePanel}
          className="min-h-0 min-w-0 flex-1 space-y-4 overflow-y-auto pb-4 pt-3 outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent"
        >
          {tab === detail && (
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-border-subtle pb-2">
              <Link to={{ hash: "#features" }} className="app-button-ghost">
                <ArrowLeft size={15} aria-hidden="true" />
                {t("settings.tabs.features")}
              </Link>
              <h2 className="text-sm font-semibold">
                {t(settingsSectionLabel(detail))}
              </h2>
            </div>
          )}
          <Suspense
            fallback={
              <p className="text-sm text-muted" role="status">
                {t("common.loading")}
              </p>
            }
          >
            {children[tab]}
          </Suspense>
        </div>
      ))}
    </div>
  );
}
