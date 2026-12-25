import { Search } from "lucide-react";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { MachineList, type MachineListItem } from "./MachineList";

export function MachineSearch({
  query,
  onChange,
}: {
  query: string;
  onChange: (query: string) => void;
}) {
  const { t } = useTranslation();
  return (
    <label className="relative min-w-0 flex-1 basis-28">
      <Search
        size={14}
        aria-hidden="true"
        className="pointer-events-none absolute left-2 top-1/2 -translate-y-1/2 text-muted"
      />
      <input
        type="search"
        className="app-input w-full pl-7"
        value={query}
        onChange={(event) => onChange(event.target.value)}
        aria-label={t("fleetMonitor.searchMachines")}
        placeholder={t("fleetMonitor.searchMachines")}
      />
    </label>
  );
}

export function MachineSidebarList<T extends MachineListItem>({
  machines,
  selectedId,
  onSelect,
  source,
  loaded,
  renderRow,
}: {
  machines: readonly T[];
  selectedId: string | null;
  onSelect: (id: string) => void;
  source: ReactNode;
  loaded: boolean;
  renderRow?: (machine: T, button: ReactNode) => ReactNode;
}) {
  const { t } = useTranslation();
  function group(local: boolean) {
    return (
      <MachineList
        machines={machines.filter((machine) => machine.local === local)}
        selectedId={selectedId}
        onSelect={onSelect}
        buttonClassName="applications-sidebar-item min-w-0 text-xs"
        currentPage
        renderRow={(machine, { button }) =>
          renderRow ? renderRow(machine, button) : button
        }
      />
    );
  }
  return (
    <>
      {group(true)}
      {source}
      {group(false)}
      {loaded && !machines.length && (
        <p className="px-2 py-1 text-xs text-muted">
          {t("fleetMonitor.noMachines", "No matching machines.")}
        </p>
      )}
    </>
  );
}
