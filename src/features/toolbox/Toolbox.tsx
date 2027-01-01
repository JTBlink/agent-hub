import {
  Boxes,
  Check,
  Cloud,
  HardDrive,
  Monitor,
  PanelLeftOpen,
  Plug,
} from "lucide-react";
import { useContext, useEffect, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { portsRoutes } from "@app/ports";
import { cloudSyncEnabled } from "@app/cloud-sync";
import { workbenchModules } from "../../app/product/workbench";
import { SidebarVisibilityContext } from "../../hooks/sidebarVisibility";
import { backupDeviceName } from "../../lib/tauri";
import { applicationExecutionsPath, currentTool, volumePath } from "./routes";

const tools = [
  { path: volumePath, label: "toolbox.volumes", icon: HardDrive },
  ...(portsRoutes.length ? [{ ...workbenchModules.ports, icon: Plug }] : []),
  { ...workbenchModules.applications, icon: Boxes },
];

export function ToolboxLinks() {
  const { t } = useTranslation();
  const { pathname, search, hash } = useLocation();
  const active = currentTool(pathname);
  return (
    <nav
      aria-label={t("toolbox.tools")}
      className="flex shrink-0 flex-col gap-1 border-b border-border-subtle p-2"
    >
      {tools.map(({ path, label, icon: Icon }) => (
        <Link
          key={path}
          to={pathname === path ? { pathname, search, hash } : path}
          replace={pathname === path}
          className="workbench-tool-link"
          aria-current={active === path ? "page" : undefined}
        >
          <Icon size={16} aria-hidden />
          <span className="truncate">{t(label)}</span>
        </Link>
      ))}
    </nav>
  );
}

function LocalDevice() {
  const { t } = useTranslation();
  const [name, setName] = useState("");
  useEffect(() => {
    if (!cloudSyncEnabled) return;
    let active = true;
    void backupDeviceName()
      .then((value) => {
        if (active) setName(value);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);
  return (
    <section className="min-h-0 flex-1 overflow-y-auto px-4 py-3">
      <h3 className="mb-2 text-xs font-semibold text-secondary">
        {t("applications.targetMachines")}
      </h3>
      <div className="flex min-h-9 items-center gap-2 text-sm text-primary">
        <Monitor size={16} className="shrink-0 text-accent" aria-hidden />
        <span className="min-w-0 flex-1 truncate" title={name || undefined}>
          {name || t("applications.local")}
        </span>
        {name && (
          <span className="text-xs text-muted">{t("applications.local")}</span>
        )}
        <Check className="shrink-0 text-accent" size={14} aria-hidden />
      </div>
    </section>
  );
}

export function ToolboxSidebar({ children }: { children: React.ReactNode }) {
  const { t } = useTranslation();
  const { pathname } = useLocation();
  return (
    <>
      <ToolboxLinks />
      {pathname === workbenchModules.applications.path ? (
        children
      ) : pathname === applicationExecutionsPath ? (
        <div className="flex-1" />
      ) : (
        <LocalDevice />
      )}
      {cloudSyncEnabled && (
        <Link
          to={workbenchModules.backup.path}
          className="flex h-10 shrink-0 items-center gap-2 border-t border-border-subtle px-4 text-xs text-secondary hover:bg-surface-hover hover:text-primary focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent"
        >
          <Cloud size={16} aria-hidden />
          {t("sidebar.backup")}
        </Link>
      )}
    </>
  );
}

export function ToolboxOpener() {
  const { t } = useTranslation();
  const visibility = useContext(SidebarVisibilityContext);
  if (!visibility?.openSidebarPanel || visibility.resourcePanelVisible)
    return null;
  return (
    <button
      type="button"
      className="app-button-ghost shrink-0 self-start"
      aria-label={t("toolbox.open")}
      onClick={() => visibility.openSidebarPanel?.("toolbox")}
    >
      <PanelLeftOpen size={15} aria-hidden />
      {t("toolbox.title")}
    </button>
  );
}
