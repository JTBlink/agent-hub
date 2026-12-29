import { useContext, useState } from "react";
import { createPortal } from "react-dom";
import { useTranslation } from "react-i18next";
import { Layers, Monitor, Server, CircleHelp } from "lucide-react";
import { SidebarVisibilityContext } from "../hooks/sidebarVisibility";
import { MachineSearch } from "./MachineSidebarList";

export function AutomationDeviceSidebar({
  hosts,
  counts,
  selected,
  onSelect,
}: {
  hosts: Map<string, string>;
  counts: Map<string, number>;
  selected: string;
  onSelect: (id: string) => void;
}) {
  const sidebar = useContext(SidebarVisibilityContext)?.routeSidebarContainer;
  const { t } = useTranslation();
  const [query, setQuery] = useState("");
  if (!sidebar) return null;
  const total = Array.from(counts.values()).reduce((a, b) => a + b, 0);
  const rows = Array.from(hosts)
    .filter(([, name]) =>
      name.toLowerCase().includes(query.trim().toLowerCase()),
    )
    .sort(
      ([a, x], [b, y]) =>
        Number(b === "local") - Number(a === "local") || x.localeCompare(y),
    );
  function row(id: string, name: string, count: number) {
    const Icon =
      id === "local"
        ? Monitor
        : id === "all"
          ? Layers
          : id === "unassigned"
            ? CircleHelp
            : Server;
    return (
      <button
        type="button"
        key={id}
        aria-current={id === selected ? "page" : undefined}
        onClick={() => onSelect(id)}
        className="applications-sidebar-item text-xs"
      >
        <Icon size={15} aria-hidden="true" />
        <span className="min-w-0 flex-1 truncate" title={name}>
          {name}
          {id === "local" && name !== t("automation.localHost") && (
            <small className="block text-muted">
              {t("automation.localHost")}
            </small>
          )}
        </span>
        <span className="tabular-nums text-muted">{count}</span>
      </button>
    );
  }
  return createPortal(
    <nav
      aria-label={t("automation.hostFilter")}
      className="flex min-h-0 flex-1 flex-col gap-1 overflow-y-auto p-2"
    >
      <h2 className="px-2 py-1 text-xs font-semibold text-secondary">
        {t("fleetMonitor.targetMachines")}
      </h2>
      <div className="flex px-2 pb-1">
        <MachineSearch query={query} onChange={setQuery} />
      </div>
      {row("all", t("automation.allHosts"), total)}
      {rows.map(([id, name]) => row(id, name, counts.get(id) ?? 0))}
      {!rows.length && (
        <p className="p-2 text-xs text-muted">{t("fleetMonitor.noMachines")}</p>
      )}
      <p className="mt-auto border-t border-border-subtle px-2 py-3 text-xs leading-5 text-muted">
        {t("automation.deviceHint")}
      </p>
    </nav>,
    sidebar,
  );
}
