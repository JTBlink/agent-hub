import { ApplicationTools } from "../toolbox/ApplicationTools";
import { List, SlidersHorizontal, X } from "lucide-react";
import { I18nextProvider } from "react-i18next";
import { MachineControls } from "../../../src/features/herdr/remote/MachineControls";
import type { Machine as RemoteMachine } from "../../../src/features/herdr/remote/api";
import { MachineList } from "../../../src/components/MachineList";
import { demoMachineI18n, supportsDemoManagement } from "./machineDemo";
import type { Machine } from "./fixtures";

export function FleetMachineSidebar({
  mode,
  machines,
  remotes,
  selected,
  configuration,
  batch,
  openManagement,
  addMachine,
  select,
  openConfiguration,
  close,
}: {
  mode: "monitor" | "applications";
  machines: Machine[];
  remotes: RemoteMachine[];
  selected: string | null;
  configuration?: boolean;
  batch?: {
    enabled: boolean;
    targets: ReadonlySet<string>;
    select: (id: string, checked: boolean) => void;
  };
  openManagement: () => void;
  addMachine: () => void;
  select: (id: string) => void;
  openConfiguration?: () => void;
  close: () => void;
}) {
  const title = mode === "applications" ? "工具箱" : "多机器监控";
  const entries = machines.map((machine) => ({
    id: machine.id,
    name: machine.source === "本机" ? "本机" : machine.name,
    local: machine.source === "本机",
    online: machine.connection === "在线",
    status: machine.connection,
  }));
  const list = (local: boolean) => (
    <MachineList
      machines={entries.filter((machine) => machine.local === local)}
      selectedId={selected}
      onSelect={select}
      buttonClassName="applications-sidebar-item min-w-0 text-xs"
      currentPage
      renderRow={(entry, { button }) =>
        batch?.enabled ? (
          <div className="flex min-w-0 items-center gap-1">
            <input
              type="checkbox"
              className="ml-2 size-3.5 shrink-0 accent-accent"
              aria-label={`将 ${entry.name} 加入批量目标`}
              checked={batch.targets.has(entry.id)}
              disabled={!entry.online || entry.id === selected}
              onChange={(event) => batch.select(entry.id, event.target.checked)}
            />
            {button}
          </div>
        ) : (
          button
        )
      }
    />
  );
  return (
    <aside
      className="fleet-machine-sidebar"
      id="fleet-machine-sidebar"
      aria-label={`${title}侧栏`}
    >
      <header className="app-sidebar-header flex min-h-9 items-center justify-between gap-2 px-3 py-1">
        <h2 className="text-xs font-semibold text-secondary">{title}</h2>
        <button
          type="button"
          className="app-button-ghost p-1"
          aria-label="收起机器侧栏"
          onClick={close}
        >
          <X size={15} />
        </button>
      </header>
      {mode === "applications" && <ApplicationTools />}
      <nav
        className="flex min-h-0 flex-1 flex-col gap-1 overflow-y-auto p-2"
        aria-label="目标机器导航"
      >
        <button
          type="button"
          className="applications-sidebar-item text-xs"
          aria-current={
            selected === null && !configuration ? "page" : undefined
          }
          onClick={() => select("")}
        >
          <List size={16} aria-hidden="true" />
          {mode === "applications" ? "应用总览" : "监控总览"}
        </button>
        {openConfiguration && (
          <button
            type="button"
            className="applications-sidebar-item text-xs"
            aria-current={configuration ? "page" : undefined}
            onClick={openConfiguration}
          >
            <SlidersHorizontal size={16} aria-hidden="true" />
            目录配置
          </button>
        )}
        <div className="mt-3 flex items-center justify-between gap-1 px-2">
          <h3 className="whitespace-nowrap text-xs font-semibold text-secondary">
            目标机器 <span className="ml-1 text-muted">{machines.length}</span>
          </h3>
        </div>
        {list(true)}
        {entries.some((entry) => !entry.local) && (
          <p className="mt-2 px-2 text-xs text-muted">远程机器 · 默认会话</p>
        )}
        {list(false)}
      </nav>
      {supportsDemoManagement && (
        <I18nextProvider i18n={demoMachineI18n}>
          <MachineControls
            machines={remotes}
            selected={remotes.find(({ id }) => id === selected)}
            overview={{
              active: selected === null,
              label: "全部机器",
              onSelect: () => select(""),
            }}
            onSelect={(machine) =>
              select(
                machine?.id ?? entries.find(({ local }) => local)?.id ?? "",
              )
            }
            onAdd={addMachine}
            onManage={openManagement}
          />
        </I18nextProvider>
      )}
    </aside>
  );
}
