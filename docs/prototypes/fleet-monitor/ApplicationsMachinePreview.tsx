import { useState } from "react";
import { Activity, Search } from "lucide-react";
import {
  SegmentedTabPanel,
  SegmentedTabs,
} from "../../../src/components/SegmentedTabs";
import type { Machine } from "./fixtures";

export type ApplicationTab = "inventory" | "tools";

const tabs = [
  { id: "inventory", label: "应用清单" },
  { id: "tools", label: "Agent 工具" },
] as const;
const catalog = [
  { name: "Codex", source: "npm", version: "0.174.0", tool: true },
  { name: "Claude Code", source: "npm", version: "2.1.337", tool: true },
  { name: "Git", source: "系统包", version: "2.52.0", tool: false },
  { name: "OpenCode", source: "npm", version: null, tool: true },
  { name: "VS Code", source: "安装包", version: null, tool: false },
];

export function ApplicationsMachinePreview({
  machines,
  selected,
  configuration,
  tab,
  selectTab,
  batch,
  batchEnabled,
  toggleBatch,
  openMonitor,
}: {
  machines: Machine[];
  selected?: Machine;
  configuration: boolean;
  tab: ApplicationTab;
  selectTab: (tab: ApplicationTab) => void;
  batch: ReadonlySet<string>;
  batchEnabled: boolean;
  toggleBatch: () => void;
  openMonitor: () => void;
}) {
  const [filter, setFilter] = useState<"已安装" | "未安装">("已安装");
  const [query, setQuery] = useState("");
  const inventory = catalog.filter(
    (app) =>
      (filter === "已安装") === Boolean(app.version) &&
      `${app.name} ${app.source}`
        .toLowerCase()
        .includes(query.trim().toLowerCase()),
  );
  const heading = configuration
    ? "目录配置"
    : selected?.source === "本机"
      ? "本机"
      : (selected?.name ?? "应用总览");
  const filterButtons = (
    <div className="app-segmented" role="group" aria-label="应用安装状态">
      {(["已安装", "未安装"] as const).map((item) => (
        <button
          type="button"
          className={`app-segmented-button ${filter === item ? "app-segmented-button-active" : ""}`}
          key={item}
          aria-pressed={filter === item}
          onClick={() => setFilter(item)}
        >
          {item}{" "}
          <span className="rounded bg-background px-1 text-xs">
            {
              catalog.filter(
                (app) => Boolean(app.version) === (item === "已安装"),
              ).length
            }
          </span>
        </button>
      ))}
    </div>
  );

  function inventoryList() {
    return (
      <>
        <div className="app-toolbar">
          {configuration ? <span>应用目录</span> : filterButtons}
          <label className="search">
            <Search size={15} />
            <input
              aria-label="搜索应用或分类"
              type="search"
              placeholder="搜索应用或分类"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
            />
          </label>
        </div>
        <ul className="app-panel demo-app-inventory">
          {(configuration
            ? catalog.filter((app) =>
                app.name.toLowerCase().includes(query.trim().toLowerCase()),
              )
            : inventory
          ).map((app) => (
            <li key={app.name}>
              <span>
                <strong>{app.name}</strong> <small>{app.source}</small>
              </span>
              <span>
                {configuration
                  ? app.tool
                    ? "Agent 工具"
                    : "开发工具"
                  : (app.version ?? "—")}
              </span>
            </li>
          ))}
        </ul>
      </>
    );
  }

  return (
    <main
      id="applications-preview"
      tabIndex={-1}
      className="workbench-editor-panel demo-app-page"
    >
      <header className="app-page-header app-toolbar">
        <div>
          <h1>{heading}</h1>
          <p className="app-page-subtitle">
            {configuration
              ? "安装来源与应用分类"
              : selected
                ? `${selected.connection} · ${selected.platform}`
                : `${machines.length} 台目标机器`}
          </p>
        </div>
        {selected && (
          <button
            type="button"
            className="app-button-secondary"
            onClick={openMonitor}
          >
            <Activity size={15} />
            查看资源监控
          </button>
        )}
      </header>
      {selected ? (
        <>
          <div className="demo-app-tabs">
            <SegmentedTabs
              id="demo-app-machine"
              label="单机应用管理"
              tabs={tabs}
              selected={tab}
              onSelect={selectTab}
            />
          </div>
          <SegmentedTabPanel
            id="demo-app-machine"
            tab="inventory"
            active={tab === "inventory"}
          >
            {selected.connection === "离线" && (
              <p className="muted">机器离线，显示上次检测的应用清单。</p>
            )}
            {inventoryList()}
          </SegmentedTabPanel>
          <SegmentedTabPanel
            id="demo-app-machine"
            tab="tools"
            active={tab === "tools"}
          >
            <section className="app-panel demo-batch">
              <div className="app-toolbar">
                <h2>
                  批量目标 <span>{batch.size}</span>
                </h2>
                <button
                  type="button"
                  className="app-button-secondary"
                  aria-pressed={batchEnabled}
                  onClick={toggleBatch}
                >
                  {batchEnabled ? "退出多选" : "多选目标"}
                </button>
              </div>
              <p>
                {machines
                  .filter((machine) => batch.has(machine.id))
                  .map((machine) =>
                    machine.source === "本机" ? "本机" : machine.name,
                  )
                  .join("、") || "选择在线机器后会列出本次目标。"}
              </p>
            </section>
            <ul className="app-panel demo-app-inventory">
              {catalog
                .filter((item) => item.tool)
                .map((app) => (
                  <li key={app.name}>
                    <strong>{app.name}</strong>
                    <span>{app.version ?? "未安装"}</span>
                  </li>
                ))}
            </ul>
          </SegmentedTabPanel>
        </>
      ) : (
        inventoryList()
      )}
    </main>
  );
}
