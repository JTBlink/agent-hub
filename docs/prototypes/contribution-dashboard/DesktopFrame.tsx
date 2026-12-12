import {
  ChartNoAxesCombined,
  CircleHelp,
  Moon,
  PanelRight,
  Search,
  PanelLeftClose,
  Sun,
  TerminalSquare,
} from "lucide-react";
import { useRef, useState, type ReactNode } from "react";
import standard from "../../../products/standard.json";
import workbench from "../../../products/workbench.json";
import logo from "../../../src-tauri/icons/128x128.png";
import { ActivityBarIcon } from "../../../src/components/ActivityBarIcon";
import { ResizableSidebar } from "../../../src/components/ResizableSidebar";

const navEntry =
  "activity-bar-item relative isolate flex w-full shrink-0 items-center justify-center";
function WorkbenchIcon({ id }: { id: string }) {
  if (id === "herdr") return <ActivityBarIcon name={TerminalSquare} />;
  const module = Object.entries(workbench.modules).find(
    ([key]) => key === id,
  )?.[1];
  return module && "icon" in module ? (
    <ActivityBarIcon name={module.icon} />
  ) : null;
}

export function DesktopFrame({
  dark,
  toggleTheme,
  sidebar,
  children,
}: {
  dark: boolean;
  toggleTheme: () => void;
  sidebar: ReactNode;
  children: ReactNode;
}) {
  const [sidebarOpen, setSidebarOpen] = useState(
    () => window.innerWidth >= 760,
  );
  const activity = useRef<HTMLButtonElement>(null);
  return (
    <div className="contribution-desktop relative flex h-full w-full flex-col overflow-hidden bg-background text-primary">
      <header className="desktop-titlebar relative z-50 flex h-[var(--app-titlebar-height)] shrink-0 select-none items-center justify-between gap-3 bg-bg-secondary pr-2">
        <div className="flex min-w-0 items-center gap-1.5 text-xs text-muted">
          <img className="size-5 shrink-0" src={logo} alt="" />
          <span>AgentHub</span>
        </div>
        <div className="desktop-command-slot flex h-6 min-w-0 items-center gap-2 rounded-md border border-border-subtle bg-surface/60 px-2 text-xs text-muted">
          <Search className="size-3 shrink-0" />
          <span className="flex-1 truncate text-center">代码贡献</span>
          <kbd aria-hidden="true" className="font-sans text-xs text-faint">
            ⌘K
          </kbd>
        </div>
        <div className="ml-auto flex shrink-0 items-center gap-2 text-muted">
          <CircleHelp
            className="desktop-chrome-icon size-3.5"
            aria-hidden="true"
          />
          <PanelRight
            className="desktop-chrome-icon size-3.5"
            aria-hidden="true"
          />
          <button
            type="button"
            className="app-button-ghost p-1"
            aria-label={dark ? "切换浅色主题" : "切换深色主题"}
            onClick={toggleTheme}
          >
            {dark ? <Sun size={14} /> : <Moon size={14} />}
          </button>
        </div>
      </header>
      <div className="relative flex min-h-0 flex-1 overflow-hidden">
        <div className="desktop-activity-group relative z-10 flex h-full shrink-0 select-none pr-1">
          <nav
            className="workbench-activity-bar flex shrink-0 flex-col bg-bg-secondary"
            aria-label="工作台活动栏"
          >
            <div className="scrollbar-hide min-h-0 flex-1 overflow-y-auto">
              {standard.sidebar.primary.flatMap((id) => {
                const existing = (
                  <span
                    key={id}
                    className={`${navEntry} text-muted`}
                    aria-hidden="true"
                  >
                    <WorkbenchIcon id={id} />
                  </span>
                );
                return id === "tasks"
                  ? [
                      existing,
                      <button
                        key="contribution-dashboard"
                        ref={activity}
                        className={`${navEntry} activity-bar-item-active text-primary`}
                        type="button"
                        aria-current="page"
                        aria-label="代码贡献"
                        aria-expanded={sidebarOpen}
                        aria-controls="contribution-sidebar"
                        title="代码贡献"
                        onClick={() => setSidebarOpen(!sidebarOpen)}
                      >
                        <ActivityBarIcon name={ChartNoAxesCombined} />
                      </button>,
                    ]
                  : [existing];
              })}
            </div>
            <div className="shrink-0" aria-hidden="true">
              {standard.sidebar.bottom.map((id) => (
                <span className={`${navEntry} text-muted`} key={id}>
                  <WorkbenchIcon id={id} />
                </span>
              ))}
            </div>
          </nav>
          <ResizableSidebar
            id="contribution-sidebar"
            storageKey="agent-hub.prototype.contributions.sidebar-width"
            hidden={!sidebarOpen}
            label="代码贡献"
            defaultWidth={220}
            minWidth={160}
            maxWidth={360}
            reserveWidth={410}
            className="workbench-sidebar-panel contribution-source-sidebar"
          >
            <header className="app-sidebar-header flex h-9 items-center justify-between gap-1 px-3">
              <h2 className="truncate text-xs font-semibold text-secondary">
                代码贡献
              </h2>
              <button
                type="button"
                className="app-button-ghost p-1"
                aria-label="隐藏代码贡献侧栏"
                onClick={() => {
                  setSidebarOpen(false);
                  activity.current?.focus();
                }}
              >
                <PanelLeftClose size={14} />
              </button>
            </header>
            {sidebar}
          </ResizableSidebar>
        </div>
        <div className="workbench-editor-panel relative mr-1 flex min-w-0 flex-1 flex-col overflow-hidden">
          <div className="workbench-page-host flex min-h-0 flex-1 flex-col overflow-hidden p-3">
            <div className="workbench-page-stack flex min-h-0 w-full min-w-0 flex-1 flex-col gap-3">
              {children}
            </div>
          </div>
        </div>
      </div>
      <footer className="workbench-statusbar flex shrink-0 items-center gap-3 bg-bg-secondary px-2 text-xs text-muted">
        <span>AgentHub</span>
        <span className="ml-auto">演示数据</span>
      </footer>
    </div>
  );
}
