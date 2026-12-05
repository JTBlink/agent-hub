import { createInstance } from "i18next";
import { initReactI18next } from "react-i18next";
import { ShortcutIcon } from "./ShortcutIcon";
// Requirements prototype: one top-toolbar design, demo state only.
import { useState, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import {
  Check,
  ChevronDown,
  ChevronRight,
  CircleHelp,
  FolderGit2,
  GitBranch,
  Layers,
  Maximize2,
  Moon,
  MoreHorizontal,
  PanelLeft,
  Plus,
  Search,
  Settings2,
  SlidersHorizontal,
  Square,
  Sun,
  Terminal,
  X,
} from "lucide-react";
import { AgentIcon } from "../../../src/components/AgentIcon";
import { ToolbarEditor } from "./ToolbarEditor";
import { initialShortcuts, NEW_TERMINAL, type Shortcut } from "./toolbarData";
import "../../../src/index.css";
import "./toolbar.css";

document.documentElement.classList.toggle(
  "dark",
  new URLSearchParams(location.search).get("theme") !== "light",
);
await createInstance()
  .use(initReactI18next)
  .init({
    lng: "zh",
    resources: { zh: { translation: { common: { close: "关闭" } } } },
  });

function IconButton({
  label,
  children,
  onClick,
  disabled = false,
}: {
  label: string;
  children: ReactNode;
  onClick?: () => void;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      className="icon-button"
      title={label}
      aria-label={label}
      disabled={disabled}
      onClick={onClick}
    >
      {children}
    </button>
  );
}

export function ToolbarPrototype() {
  const [items, setItems] = useState(initialShortcuts);
  const [labels, setLabels] = useState(true);
  const [editing, setEditing] = useState(
    new URLSearchParams(location.search).get("edit") === "1",
  );
  const [dark, setDark] = useState(
    document.documentElement.classList.contains("dark"),
  );
  const [tabs, setTabs] = useState<
    { id: string; label: string; agent: string; shortcut?: Shortcut }[]
  >([
    { id: "design", label: "设计快捷工具栏", agent: "codex" },
    { id: "shell", label: "终端", agent: "" },
  ]);
  const [activeTab, setActiveTab] = useState("design");
  const [notice, setNotice] = useState("");
  const [split, setSplit] = useState(false);
  const [stopped, setStopped] = useState<string[]>([]);
  const [events, setEvents] = useState<string[]>([]);
  const lastLaunch = tabs.find((tab) => tab.id === activeTab)?.shortcut ?? null;
  const running = Boolean(lastLaunch?.agent) && !stopped.includes(activeTab);
  const [compact, setCompact] = useState(false);
  const visible = items.filter((item) => item.visible);
  const run = (item: Shortcut) => {
    if (item.agent) {
      const id = `demo-${Date.now()}`;
      setTabs([
        ...tabs,
        {
          id,
          label: item.label,
          agent: item.agent ?? "",
          shortcut: { ...item },
        },
      ]);
      setActiveTab(id);
      const message = `${item.label} · ${item.target === "herdr" ? "Herdr 新标签页" : "内嵌终端"} · ${item.schemeName ?? (item.scheme === "default" ? "跟随默认方案" : "代码审查")} · ~/projects/agent-hub`;
      setEvents([...events, message]);
      setNotice(`已预览启动 ${item.label}`);
    } else if (item.id === "split") {
      setSplit(!split);
      setNotice(split ? "已合并面板" : "已左右分屏");
    } else setNotice(`${item.label} · 操作预览`);
  };
  return (
    <main className={`toolbar-host ${compact ? "compact-demo" : ""}`}>
      <header className="host-titlebar">
        <span className="host-mark">
          <Layers size={15} /> AgentHub
        </span>
        <span className="titlebar-search">
          <Search size={13} />
          agent-hub<kbd>⌘ K</kbd>
        </span>
        <span className="prototype-badge">交互原型</span>
        <IconButton
          label={dark ? "切换浅色主题" : "切换深色主题"}
          onClick={() => {
            setDark(!dark);
            document.documentElement.classList.toggle("dark", !dark);
          }}
        >
          {dark ? <Sun size={15} /> : <Moon size={15} />}
        </IconButton>
      </header>
      <div className="workspace-frame">
        <nav className="activity-rail" aria-label="工作区">
          <IconButton label="项目">
            <PanelLeft size={19} />
          </IconButton>
          <IconButton label="终端">
            <Terminal size={19} />
          </IconButton>
          <IconButton label="Git">
            <GitBranch size={19} />
          </IconButton>
          <span className="rail-spacer" />
          <IconButton label="设置">
            <Settings2 size={19} />
          </IconButton>
        </nav>
        <aside className="project-sidebar">
          <div className="sidebar-heading">
            项目
            <MoreHorizontal size={16} />
          </div>
          <div className="sidebar-project">
            <ChevronDown size={13} />
            <FolderGit2 size={15} />
            agent-hub
          </div>
          <div className="sidebar-branch">
            <GitBranch size={13} />
            main<span>当前</span>
          </div>
          <div className="sidebar-section">工作区</div>
          <div className="sidebar-selected">
            <Terminal size={14} />
            终端<span>{tabs.length}</span>
          </div>
          <div className="sidebar-item">
            <GitBranch size={14} />
            源代码管理<span>3</span>
          </div>
          <div className="sidebar-item">
            <Layers size={14} />
            项目技能
          </div>
          <div className="sidebar-section">最近打开</div>
          <div className="sidebar-item">
            <ChevronRight size={12} />
            docs
          </div>
          <div className="sidebar-item">
            <ChevronRight size={12} />
            src
          </div>
          <div className="sidebar-item">
            <ChevronRight size={12} />
            package.json
          </div>
          <div className="sidebar-note">
            当前项目
            <br />
            <code>~/projects/agent-hub</code>
          </div>
        </aside>
        <section className="terminal-workspace" aria-label="终端工作区">
          <div className="tab-strip" role="tablist" aria-label="终端标签">
            {tabs.map((tab) => (
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === tab.id}
                key={tab.id}
                className={`terminal-tab ${activeTab === tab.id ? "active" : ""}`}
                onClick={() => setActiveTab(tab.id)}
              >
                {tab.agent ? (
                  <AgentIcon
                    agentKey={tab.agent}
                    className="h-4 w-4 !border-0 !bg-transparent"
                  />
                ) : (
                  <Terminal size={14} />
                )}
                <span>{tab.label}</span>
                <span className="tab-dot" />
                <X size={12} aria-hidden="true" />
              </button>
            ))}
            <IconButton
              label="新建终端标签页"
              onClick={() => run(NEW_TERMINAL)}
            >
              <Plus size={16} />
            </IconButton>
          </div>
          <div className="unified-toolbar" aria-label="终端顶部工具栏">
            <div className="pinned-shortcuts">
              {[true, false].map((agentGroup) => {
                const group = agentGroup ? "Agent 启动" : "终端操作";
                const entries = visible.filter(
                  (item) => Boolean(item.agent) === agentGroup,
                );
                return (
                  entries.length > 0 && (
                    <div
                      className="demo-shortcut-group"
                      role="group"
                      aria-label={group}
                      key={group}
                    >
                      <span className="demo-shortcut-group-label">{group}</span>
                      {entries.map((item) => (
                        <button
                          type="button"
                          key={item.id}
                          className={`toolbar-shortcut ${item.agent ? "agent-shortcut" : ""}`}
                          aria-label={
                            item.agent ? `快速启动${item.label}` : item.label
                          }
                          title={`${item.description}${item.agent ? ` · ${item.target === "herdr" ? "Herdr" : "内嵌终端"} · ${item.schemeName ?? (item.scheme === "default" ? "跟随默认方案" : "代码审查")}` : ""}`}
                          onClick={() => run(item)}
                        >
                          <ShortcutIcon item={item} />
                          {labels && (
                            <span className="shortcut-label">
                              <span>{item.label}</span>
                              {item.agent && item.scheme !== "default" && (
                                <small className="shortcut-scheme">
                                  {item.schemeName ?? "审查"}
                                </small>
                              )}
                            </span>
                          )}
                        </button>
                      ))}
                    </div>
                  )
                );
              })}
            </div>
            <span className="toolbar-spacer" />
            <div className="session-actions">
              {lastLaunch?.agent && lastLaunch.target === "embedded" && (
                <IconButton
                  label="停止当前任务"
                  disabled={!running || lastLaunch?.target !== "embedded"}
                  onClick={() => {
                    setStopped([...stopped, activeTab]);
                    setNotice("已停止当前演示任务");
                  }}
                >
                  <Square size={13} />
                </IconButton>
              )}
              <IconButton
                label="放大当前面板"
                onClick={() => setNotice("放大面板 · 操作预览")}
              >
                <Maximize2 size={14} />
              </IconButton>
            </div>
            <span className="toolbar-divider" />
            <button
              type="button"
              className="customize-button"
              onClick={() => setEditing(true)}
              title="自定义工具栏"
              aria-label="自定义工具栏"
            >
              <SlidersHorizontal size={15} />
              <span>自定义</span>
            </button>
          </div>
          <div className={`terminal-body ${split ? "is-split" : ""}`}>
            <div className="terminal-pane">
              <div className="terminal-context">
                <span>
                  {activeTab === "design"
                    ? "Codex"
                    : tabs.find((tab) => tab.id === activeTab)?.label}
                </span>
                <code>~/projects/agent-hub</code>
              </div>
              {activeTab === "design" ? (
                <div className="terminal-conversation">
                  <p className="terminal-prompt">
                    <ChevronRight size={15} />
                    把常用工具放在顶部，一键启动 Codex。
                  </p>
                  <div className="assistant-message">
                    <span className="message-dot" />
                    <div>
                      <p>所有操作，都在标签页下方。</p>
                      <p className="terminal-muted">
                        常用
                        Agent、终端与面板操作统一收在一行。点击图标即可启动，点击右侧「自定义」调整顺序和显示内容。
                      </p>
                    </div>
                  </div>
                  <div className="terminal-result">
                    <Check size={14} />
                    <span>使用当前项目目录</span>
                    <Check size={14} />
                    <span>跟随已有启动方案</span>
                  </div>
                  <div className="terminal-code">
                    <span className="terminal-muted">$</span> git status --short
                    <br />
                    <span className="terminal-success">
                      工作区干净，可以开始新的任务。
                    </span>
                  </div>
                  <p className="terminal-muted completed-line">
                    任务完成 · 现在可以从顶部启动你的下一个 Agent。
                  </p>
                </div>
              ) : (
                <div className="terminal-conversation">
                  <p className="terminal-prompt">
                    <ChevronRight size={15} />
                    {lastLaunch?.agent
                      ? `${lastLaunch.label} 已准备就绪`
                      : "新的终端会话"}
                  </p>
                  <div className="terminal-code">
                    项目目录 ~/projects/agent-hub
                    <br />
                    启动位置
                    {lastLaunch?.target === "herdr"
                      ? "Herdr · 新标签页"
                      : "内嵌终端 · 新标签页"}
                    <br />
                    启动方案
                    {lastLaunch?.schemeName ??
                      (lastLaunch?.scheme === "review"
                        ? "代码审查"
                        : "跟随默认方案")}
                  </div>
                  <p className="terminal-muted">
                    这是交互演示，未启动真实进程。
                  </p>
                </div>
              )}
              <div className="terminal-input">
                <span>›</span>
                <span className="terminal-muted">
                  {running ? "继续描述你的任务…" : "输入命令或描述你的任务…"}
                </span>
                <span className="terminal-cursor" />
              </div>
            </div>
            {split && (
              <div className="terminal-pane second-pane">
                <div className="terminal-context">
                  <span>终端</span>
                  <code>当前项目</code>
                </div>
                <div className="terminal-code">
                  ~/projects/agent-hub
                  <br />
                  <br />❯ <span className="terminal-cursor" />
                </div>
              </div>
            )}
          </div>
          {notice && (
            <div className="toolbar-toast" role="status">
              <Check size={14} />
              {notice}
              <button
                type="button"
                className="icon-button"
                aria-label="关闭提示"
                onClick={() => setNotice("")}
              >
                <X size={12} />
              </button>
            </div>
          )}
        </section>
      </div>
      <footer className="global-status">
        <span>
          <GitBranch size={12} />
          main
        </span>
        <span>
          <Check size={12} />
          工作区就绪
        </span>
        <span className="status-spacer" />
        <button type="button" onClick={() => setCompact(!compact)}>
          {compact ? "恢复完整宽度" : "预览窄工具栏"}
        </button>
        <span>仅演示 · 刷新后重置</span>
        <CircleHelp size={13} />
      </footer>
      {editing && (
        <ToolbarEditor
          items={items}
          labels={labels}
          onClose={() => setEditing(false)}
          onSave={(next, nextLabels) => {
            setItems(next);
            setLabels(nextLabels);
            setEditing(false);
            setNotice("工具栏已更新");
          }}
        />
      )}
      <details className="prototype-state">
        <summary>原型状态</summary>
        <pre>
          {JSON.stringify(
            { items, activeTab, lastLaunch, split, events },
            null,
            2,
          )}
        </pre>
      </details>
    </main>
  );
}

createRoot(document.getElementById("root")!).render(<ToolbarPrototype />);
