import { PrototypeActivities } from "../PrototypeActivities";
import { demo, machines } from "./demo";
import { useState } from "react";
import { createRoot } from "react-dom/client";
import {
  HashRouter,
  Routes,
  Route,
  Navigate,
  useLocation,
} from "react-router-dom";
import {
  CloudCheck,
  ChevronRight,
  Monitor,
  Laptop,
  PanelLeftClose,
  PanelLeftOpen,
  Check,
  Moon,
  Sun,
  TerminalSquare,
  Search,
  RotateCcw,
  Boxes,
  GitBranch,
} from "lucide-react";
import i18next from "i18next";
import { initReactI18next } from "react-i18next";
import { Toaster } from "sonner";
import { volumePath } from "../../../src/features/toolbox/routes";
import { ToolboxLinks } from "../../../src/features/toolbox/Toolbox";
import Volumes from "../../../src/features/toolbox/Volumes";
import Ports from "../../../src/features/ports/PortManagementPage";
import { ActivityBarIcon } from "../../../src/components/ActivityBarIcon";
import standard from "../../../products/standard.json";
import { modules } from "../../../products/workbench.json";
import zh from "../../../src/i18n/zh.json";
import logo from "../../../src-tauri/icons/32x32.png";
import "./style.css";

void i18next.use(initReactI18next).init({
  lng: "zh",
  resources: { zh: { translation: zh } },
  interpolation: { escapeValue: false },
});
const names: Record<string, string> = {
  [volumePath]: zh.toolbox.volumes,
  "/ports": zh.ports.title,
  "/applications": zh.applications.title,
};
function rail(id: string, toggle: () => void, expanded: boolean) {
  const item = modules[id as keyof typeof modules];
  const icon = (
    <ActivityBarIcon
      name={item && "icon" in item ? item.icon : TerminalSquare}
    />
  );
  return id === "toolbox" ? (
    <button
      className="rail active activity-bar-item"
      aria-label="工具箱"
      title="工具箱"
      key={id}
      onClick={toggle}
      aria-expanded={expanded}
    >
      {icon}
    </button>
  ) : (
    <span key={id} className="rail" aria-hidden>
      {icon}
    </span>
  );
}

const catalog = [
  ["Codex", "0.180.0", "0.181.0", "npm"],
  ["Claude Code", "2.1.0", "2.1.0", "npm"],
  ["Git", "2.52.0", "2.52.0", "Homebrew"],
  ["Visual Studio Code", "", "1.107.0", "Homebrew"],
  ["Node.js", "24.10.0", "24.12.0", "Homebrew"],
];
const versions = machines.map((_, i) =>
  catalog.map((row, j) => (i === 1 && j === 1 ? "" : row[1])),
);
export function Apps() {
  const [query, setQuery] = useState("");
  const [list, setList] = useState(versions[demo.machine]);
  const [record, setRecord] = useState("");
  const rows = catalog
    .map(([name, , latest, manager], index) => ({
      name,
      latest,
      manager,
      index,
    }))
    .filter((r) => r.name.toLowerCase().includes(query.trim().toLowerCase()));
  return (
    <section className="space-y-4">
      <header className="workbench-document-header flex items-center gap-2">
        <Boxes size={16} />
        <h1 className="app-page-title">应用管理</h1>
      </header>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <label className="flex items-center gap-2">
          <Search size={16} />
          <input
            className="app-input"
            type="search"
            placeholder="搜索应用"
            aria-label="搜索应用"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </label>
        <span className="text-muted">
          已安装 {list.filter(Boolean).length} / {list.length}
        </span>
      </div>
      <div className="rounded-xl border border-border bg-surface divide-y divide-border">
        {rows.map(({ name, index, latest, manager }) => (
          <div className="flex items-center gap-3 p-3" key={name}>
            <span className="device-icon">{name[0]}</span>
            <div className="flex-1">
              <b>{name}</b>
              <p className="text-xs text-muted">
                {manager} · {list[index] || "未安装"}
              </p>
            </div>
            {list[index] === latest ? (
              <span className="text-xs text-secondary">已是最新</span>
            ) : (
              <button
                className="app-button-secondary"
                onClick={() => {
                  const next = list.slice();
                  next[index] = latest;
                  versions[demo.machine] = next;
                  setList(next);
                  setRecord(name + " 已模拟更新至 " + latest);
                }}
              >
                {list[index] ? "升级" : "安装"} {latest}
              </button>
            )}
          </div>
        ))}
        {!rows.length && <p className="p-4 text-muted">没有匹配的应用</p>}
      </div>
      <p role="status">{record}</p>
    </section>
  );
}
export function App() {
  const [expanded, setExpanded] = useState(true);
  const toggle = () => setExpanded((value) => !value);
  const item = (id: string) => rail(id, toggle, expanded);
  const [dark, setDark] = useState(true);
  const [machine, setMachine] = useState(0);
  const { pathname } = useLocation();
  const title = names[pathname];
  return (
    <div className="shell">
      <header className="top">
        <div className="flex items-center gap-2">
          <img src={logo} width={21} height={21} alt="" />
          <b>AgentHub</b>
          <span className="tag">交互原型</span>
        </div>
        <div className="crumb">
          <span>工具箱</span>
          {title && (
            <>
              <ChevronRight size={14} />
              {title}
            </>
          )}
        </div>
        <div className="flex items-center gap-2">
          <button
            className="app-button-ghost"
            title="切换主题"
            aria-label="切换主题"
            onClick={() => {
              setDark(!dark);
              document.documentElement.classList.toggle("dark", !dark);
            }}
          >
            {dark ? <Sun size={16} /> : <Moon size={16} />}
          </button>
          <button
            className="app-button-ghost"
            title="重置演示"
            aria-label="重置演示"
            onClick={() => location.reload()}
          >
            <RotateCcw size={15} />
          </button>
        </div>
      </header>
      <div className="flex min-h-0 flex-1 gap-1">
        <nav className="workbench-activity-bar flex flex-col shrink-0 bg-bg-secondary">
          <PrototypeActivities
            active="toolbox"
            render={(id) => (id === "toolbox" ? item(id) : null)}
          />
          <div>{standard.sidebar.bottom.map(item)}</div>
        </nav>
        {expanded && (
          <aside className="panel">
            <header className="app-sidebar-header">
              <h2>工具箱</h2>
              <button
                className="app-button-ghost"
                aria-label="收起工具箱"
                title="收起工具箱"
                onClick={toggle}
              >
                <PanelLeftClose size={15} />
              </button>
            </header>
            <ToolboxLinks />
            <section className="devices" aria-label="切换演示设备">
              <h3>演示设备</h3>
              {machines.map((name, i) => {
                const Icon = i === 0 ? Monitor : Laptop;
                return (
                  <button
                    key={name}
                    aria-pressed={machine === i}
                    onClick={() => {
                      demo.machine = i;
                      setMachine(i);
                    }}
                  >
                    <Icon size={16} />
                    <span>{name}</span>
                    {machine === i && (
                      <Check size={14} className="text-accent" />
                    )}
                  </button>
                );
              })}
            </section>
            <div className="sync">
              <CloudCheck size={16} className="text-success" />
              GitHub 云同步 · 模拟
            </div>
          </aside>
        )}
        <main
          className="workbench-editor-panel workbench-page-host min-w-0 flex-1 overflow-y-auto p-3"
          key={machine + pathname}
        >
          {!expanded && (
            <button
              className="app-button-ghost mb-4"
              onClick={toggle}
              aria-label="展开工具箱"
            >
              <PanelLeftOpen size={15} /> 工具箱
            </button>
          )}
          <div className="workbench-page-stack">
            <Routes>
              <Route path={volumePath} element={<Volumes />} />
              <Route path="/ports" element={<Ports />} />
              <Route path="/applications" element={<Apps />} />
              <Route path="*" element={<Navigate replace to={volumePath} />} />
            </Routes>
          </div>
        </main>
      </div>
      <footer className="workbench-statusbar flex items-center justify-between px-3 text-muted">
        <span className="flex items-center gap-2">
          <GitBranch size={13} />
          main
        </span>
        <span>示例数据 · 操作仅在当前页面生效</span>
      </footer>
      <Toaster theme={dark ? "dark" : "light"} />
    </div>
  );
}
createRoot(document.getElementById("root")!).render(
  <HashRouter>
    <App />
  </HashRouter>,
);
