import { useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import {
  Activity,
  ArrowUpRight,
  CircleAlert,
  Link2,
  Moon,
  Search,
  Server,
  Sun,
  Unplug,
} from "lucide-react";
import "./prototype.css";
import { MachineList } from "../../../src/components/MachineList";
import { metrics, type Machine } from "./fixtures";
import { DemoHerdrMachineManagement } from "./DemoHerdrMachineManagement";
import {
  ApplicationsMachinePreview,
  type ApplicationTab,
} from "./ApplicationsMachinePreview";
import { FleetMachineSidebar } from "./FleetMachineSidebar";
import {
  demoRemoteMachines,
  demoSession,
  monitorMachines,
  supportsDemoManagement,
} from "./machineDemo";
import type { Machine as RemoteMachine } from "../../../src/features/herdr/remote/api";
import { useOrderedMachines } from "../../../src/features/herdr/remote/useMachines";
import { FleetActivityBar } from "./FleetActivityBar";
import { MachineDetail } from "./MachineDetail";
import { MetricReading } from "./readings";

const filters = ["全部", "需关注", "在线", "离线", "提醒"] as const;
const sorts = ["异常优先", ...metrics] as const;
const attention = (machine: Machine) =>
  Boolean(machine.alert) || machine.sampling === "采样超时";
const notices = new Map([
  ["build-linux", { title: "CPU 持续高负载", time: "14:28" }],
  ["dev-arm", { title: "采样持续超时", time: "14:31" }],
  ["mac-mini", { title: "机器离线", time: "14:21" }],
]);

function statusOrder(machine: Machine) {
  if (machine.alert) return 0;
  if (machine.sampling === "采样超时") return 1;
  if (machine.connection === "离线") return 2;
  return machine.sampling === "等待首样" ? 4 : 3;
}

export function App() {
  const [mode, setMode] = useState<"monitor" | "applications">(() =>
    new URLSearchParams(location.search).get("view") === "applications"
      ? "applications"
      : "monitor",
  );
  const [applicationId, setApplicationId] = useState("");
  const [appConfiguration, setAppConfiguration] = useState(false);
  const [applicationTab, setApplicationTab] =
    useState<ApplicationTab>("inventory");
  const [batchEnabled, setBatchEnabled] = useState(false);
  const [extras, setExtras] = useState(() => new Set<string>());
  const [filter, setFilter] = useState<(typeof filters)[number]>("全部");
  const [sort, setSort] = useState<(typeof sorts)[number]>("异常优先");
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState("build-linux");
  const [inventory, setRemotes] = useState(demoRemoteMachines);
  const { machines: remotes, pins } = useOrderedMachines(
    inventory,
    demoSession,
    supportsDemoManagement,
  );
  const [sidebarOpen, setSidebarOpen] = useState(
    () => window.innerWidth >= 1100,
  );
  const [management, setManagement] = useState<"manage" | "add" | null>(null);
  const managing = management === "manage";
  const machines = monitorMachines(remotes);
  const [dark, setDark] = useState(true);
  const [unread, setUnread] = useState(() => new Set(notices.keys()));
  const alertButton = useRef<HTMLButtonElement>(null);
  const focusHeading = useRef(false);
  const focusInventory = useRef(false);
  const inventoryHeading = useRef<HTMLHeadingElement>(null);
  const term = query.trim().toLowerCase();
  const visible = machines
    .filter(
      (machine) =>
        (filter === "全部" ||
          (filter === "需关注" && attention(machine)) ||
          (filter === "提醒" && notices.has(machine.id)) ||
          filter === machine.connection) &&
        `${machine.name} ${machine.platform} ${machine.source}`
          .toLowerCase()
          .includes(term),
    )
    .sort((a, b) => {
      if (sort === "异常优先") return statusOrder(a) - statusOrder(b);
      const index = metrics.indexOf(sort);
      const reading = (machine: Machine) =>
        machine.sampling === "正常" ? (machine.used?.[index] ?? -1) : -1;
      return reading(b) - reading(a) || statusOrder(a) - statusOrder(b);
    });
  const appMachine = machines.find((machine) => machine.id === applicationId);
  const batchTargets = new Set(
    machines
      .filter(
        ({ id, connection }) =>
          connection === "在线" &&
          (id === appMachine?.id || (batchEnabled && extras.has(id))),
      )
      .map(({ id }) => id),
  );
  const active = visible.find((item) => item.id === selected);
  const online = machines.filter((item) => item.connection === "在线").length;
  const summaries = [
    { label: "全部机器", count: machines.length, filter: "全部", Icon: Server },
    {
      label: "在线",
      count: online,
      total: machines.length,
      filter: "在线",
      Icon: Link2,
    },
    {
      label: "需关注",
      count: machines.filter(attention).length,
      filter: "需关注",
      Icon: CircleAlert,
    },
    {
      label: "离线",
      count: machines.length - online,
      filter: "离线",
      Icon: Unplug,
    },
  ] as const;

  useEffect(() => {
    alertButton.current?.scrollIntoView({ block: "nearest" });
  }, []);

  useEffect(() => {
    if (mode === "monitor" && focusInventory.current) {
      focusInventory.current = false;
      inventoryHeading.current?.focus();
    }
    if (mode === "monitor" && active && focusHeading.current) {
      focusHeading.current = false;
      document.getElementById("machine-detail")?.focus();
    }
  }, [active, mode]);

  function openAlertFilter() {
    setMode("monitor");
    focusInventory.current = mode !== "monitor";
    setManagement(null);
    setFilter("提醒");
    setQuery("");
    setSort("异常优先");
    if (matchMedia("(max-width: 1099px)").matches) setSidebarOpen(false);
    inventoryHeading.current?.focus();
  }

  function openMachine(id: string, focus: boolean) {
    if (unread.has(id)) {
      setUnread((current) => {
        const next = new Set(current);
        next.delete(id);
        return next;
      });
    }
    focusHeading.current = focus;
    if (selected === id && active && focus) {
      document.getElementById("machine-detail")?.focus();
      focusHeading.current = false;
    }
    setSelected(id);
  }

  function updateMachines(values: RemoteMachine[]) {
    setRemotes(values);
    const ids = new Set(values.map(({ id }) => id));
    setUnread((current) => new Set([...current].filter((id) => ids.has(id))));
    if (
      selected &&
      selected !== machines.find((machine) => machine.source === "本机")?.id &&
      !ids.has(selected)
    )
      setSelected("");
  }

  function closeSidebar() {
    setSidebarOpen(false);
    alertButton.current?.focus();
  }

  function selectApplicationMachine(id: string) {
    if (id !== applicationId) {
      setApplicationTab("inventory");
      setBatchEnabled(false);
      setExtras(new Set());
    }
    setApplicationId(id);
    setAppConfiguration(false);
  }

  function switchMode(next: typeof mode) {
    setSidebarOpen(next !== mode || managing ? true : !sidebarOpen);
    setManagement(null);
    setMode(next);
  }

  function selectSidebarMachine(id: string) {
    setFilter("全部");
    setQuery("");
    const narrow = matchMedia("(max-width: 1099px)").matches;
    if (narrow) setSidebarOpen(false);
    if (mode === "applications") {
      selectApplicationMachine(id);
      if (narrow) document.getElementById("applications-preview")?.focus();
    } else {
      openMachine(id, Boolean(id) && narrow);
      if (!id && narrow) inventoryHeading.current?.focus();
    }
  }

  return (
    <>
      <header className="app-bar">
        <span className="app-name">
          <Activity size={17} />
          AgentHub
        </span>
        <div className="header-actions">
          <span className="demo">演示数据</span>
          <button
            className="icon-button"
            type="button"
            aria-label={dark ? "切换浅色主题" : "切换深色主题"}
            onClick={() => {
              document.documentElement.classList.toggle("dark", !dark);
              setDark(!dark);
            }}
          >
            {dark ? <Sun size={18} /> : <Moon size={18} />}
          </button>
        </div>
      </header>
      <div className="app-frame">
        <FleetActivityBar
          button={alertButton}
          unread={unread.size}
          panelOpen={sidebarOpen}
          managing={managing}
          mode={mode}
          showApplications={() => switchMode("applications")}
          openManagement={
            supportsDemoManagement ? () => setManagement("manage") : undefined
          }
          togglePanel={() => switchMode("monitor")}
          openAlerts={openAlertFilter}
        />
        {managing ? (
          <DemoHerdrMachineManagement
            pins={pins}
            machines={remotes}
            update={updateMachines}
            select={selectSidebarMachine}
            back={() => setManagement(null)}
          />
        ) : (
          sidebarOpen && (
            <FleetMachineSidebar
              mode={mode}
              machines={machines}
              remotes={remotes}
              addMachine={() => setManagement("add")}
              selected={
                (mode === "applications" ? appMachine : active)?.id ?? null
              }
              configuration={mode === "applications" && appConfiguration}
              openConfiguration={
                mode === "applications"
                  ? () => {
                      selectApplicationMachine("");
                      setAppConfiguration(true);
                    }
                  : undefined
              }
              batch={
                mode === "applications" &&
                appMachine &&
                applicationTab === "tools"
                  ? {
                      enabled: batchEnabled,
                      targets: batchTargets,
                      select: (id, checked) =>
                        setExtras((current) => {
                          const next = new Set(current);
                          if (checked) next.add(id);
                          else next.delete(id);
                          return next;
                        }),
                    }
                  : undefined
              }
              openManagement={() => setManagement("manage")}
              select={selectSidebarMachine}
              close={closeSidebar}
            />
          )
        )}
        {management === "add" && (
          <DemoHerdrMachineManagement
            pins={pins}
            addOnly
            machines={remotes}
            update={updateMachines}
            select={selectSidebarMachine}
            back={() => setManagement(null)}
          />
        )}
        {mode === "applications" ? (
          <ApplicationsMachinePreview
            machines={machines}
            selected={appMachine}
            configuration={appConfiguration}
            tab={applicationTab}
            selectTab={setApplicationTab}
            batch={batchTargets}
            batchEnabled={batchEnabled}
            toggleBatch={() => {
              setBatchEnabled(!batchEnabled);
              if (batchEnabled) setExtras(new Set());
              else setSidebarOpen(true);
            }}
            openMonitor={() => {
              if (!appMachine) return;
              setMode("monitor");
              setFilter("全部");
              setQuery("");
              openMachine(appMachine.id, true);
            }}
          />
        ) : (
          <main id="fleet" className="workbench-editor-panel">
            <header className="page-heading">
              <div>
                <h1>多机器监控</h1>
                <p>本机与 Herdr 远程机器</p>
              </div>
              <span className="sampling">
                快照 <time dateTime="14:32:05">14:32:05</time>
              </span>
            </header>
            <section className="summary panel" aria-label="机器状态总览">
              {summaries.map(
                ({ label, count, filter: key, Icon, ...options }) => (
                  <button
                    type="button"
                    className="summary-item"
                    key={label}
                    data-label={label}
                    aria-pressed={filter === key}
                    onClick={() => {
                      setFilter(key);
                      setQuery("");
                    }}
                  >
                    <span className="summary-icon">
                      <Icon size={17} />
                    </span>
                    <span className="summary-reading">
                      <span>{label}</span>
                      <strong>
                        {count}
                        {"total" in options && (
                          <small> / {options.total}</small>
                        )}
                      </strong>
                    </span>
                    <ArrowUpRight
                      className="summary-arrow"
                      size={14}
                      aria-hidden="true"
                    />
                  </button>
                ),
              )}
            </section>
            <div className={active ? "workspace split" : "workspace"}>
              <section
                id="fleet-machines"
                className="inventory panel"
                aria-label="机器列表"
              >
                <header className="inventory-heading">
                  <h2 ref={inventoryHeading} tabIndex={-1}>
                    {filter === "提醒" ? "有提醒的机器" : "机器"}{" "}
                    <span aria-live="polite">{visible.length}</span>
                  </h2>
                  <label className="search">
                    <Search size={16} />
                    <input
                      type="search"
                      aria-label="搜索机器"
                      placeholder="搜索主机名、系统或来源"
                      value={query}
                      onChange={(event) => setQuery(event.target.value)}
                    />
                  </label>
                </header>
                <div className="table-toolbar">
                  <div
                    role="group"
                    aria-label="机器状态筛选"
                    className="app-segmented flex-wrap"
                  >
                    {filters.map((item) => (
                      <button
                        type="button"
                        key={item}
                        aria-pressed={filter === item}
                        className={`app-segmented-button ${filter === item ? "app-segmented-button-active" : ""}`}
                        onClick={() => setFilter(item)}
                      >
                        {item}
                        <span className="ml-1.5 rounded bg-background px-1 text-xs tabular-nums text-muted">
                          {item === "提醒"
                            ? unread.size
                            : summaries.find((entry) => entry.filter === item)
                                ?.count}
                        </span>
                      </button>
                    ))}
                  </div>
                  <div
                    role="group"
                    aria-label="机器排序"
                    className="app-segmented flex-wrap sort-options"
                  >
                    {sorts.map((item) => (
                      <button
                        type="button"
                        key={item}
                        aria-pressed={sort === item}
                        className={`app-segmented-button ${sort === item ? "app-segmented-button-active" : ""}`}
                        onClick={() => setSort(item)}
                      >
                        {item}
                      </button>
                    ))}
                  </div>
                </div>
                {filter === "提醒" && (
                  <div className="inline-alert-toolbar">
                    <span role="status">{unread.size} 条未读提醒</span>
                    <button
                      type="button"
                      className="app-button-ghost"
                      disabled={!unread.size}
                      onClick={() => {
                        setUnread(new Set());
                        inventoryHeading.current?.focus();
                      }}
                    >
                      全部标为已读
                    </button>
                  </div>
                )}
                <div className="table-scroll">
                  <table className="machine-table">
                    <thead>
                      <tr>
                        {["机器", "状态 / 采样", ...metrics, "最后采样"].map(
                          (item) => (
                            <th key={item} scope="col">
                              {item}
                            </th>
                          ),
                        )}
                      </tr>
                    </thead>
                    <tbody>
                      <MachineList
                        machines={visible.map((machine) => ({
                          id: machine.id,
                          name: machine.name,
                          local: machine.source === "本机",
                          online: machine.connection === "在线",
                          status: machine.connection,
                          description: `${machine.platform} / ${machine.source}`,
                          machine,
                        }))}
                        selectedId={active?.id ?? null}
                        buttonClassName="machine-button"
                        showStatus={false}
                        onSelect={(id) =>
                          openMachine(
                            id,
                            filter === "提醒" ||
                              matchMedia("(max-width: 1100px)").matches,
                          )
                        }
                        renderRow={({ machine }, { button, status }) => {
                          const notice = notices.get(machine.id);
                          const isUnread = unread.has(machine.id);
                          return (
                            <tr
                              data-selected={active?.id === machine.id}
                              data-stale={machine.sampling !== "正常"}
                            >
                              <td className="machine-name">{button}</td>
                              <td className="machine-state">
                                {status}
                                {isUnread && (
                                  <span className="inline-unread">未读</span>
                                )}
                                {notice ? (
                                  <small
                                    className={
                                      isUnread ? "row-warning" : undefined
                                    }
                                  >
                                    {notice.title}{" "}
                                    <time dateTime={notice.time}>
                                      {notice.time}
                                    </time>
                                  </small>
                                ) : machine.alert ? (
                                  <small className="row-warning">
                                    {machine.alert.detail}
                                  </small>
                                ) : (
                                  machine.sampling !== "正常" && (
                                    <small>{machine.sampling}</small>
                                  )
                                )}
                              </td>
                              {metrics.map((item) => (
                                <td
                                  key={item}
                                  className="machine-metric"
                                  data-label={item}
                                >
                                  <MetricReading
                                    machine={machine}
                                    metric={item}
                                  />
                                </td>
                              ))}
                              <td className="last-seen">
                                {machine.sampledAt ? (
                                  <time
                                    dateTime={machine.sampledAt}
                                    title={machine.sampledAt}
                                  >
                                    {machine.age}
                                  </time>
                                ) : (
                                  "—"
                                )}
                              </td>
                            </tr>
                          );
                        }}
                      />
                    </tbody>
                  </table>
                </div>
                {!visible.length && (
                  <p className="empty" role="status">
                    没有符合筛选条件的机器。
                  </p>
                )}
              </section>
              {active && (
                <MachineDetail
                  key={active.id}
                  machine={active}
                  openApplications={() => {
                    selectApplicationMachine(active.id);
                    setMode("applications");
                  }}
                  close={() => {
                    document
                      .querySelector<HTMLButtonElement>(
                        ".machine-button[aria-current='true']",
                      )
                      ?.focus();
                    setSelected("");
                  }}
                />
              )}
            </div>
          </main>
        )}
      </div>
    </>
  );
}

createRoot(document.getElementById("root")!).render(<App />);
