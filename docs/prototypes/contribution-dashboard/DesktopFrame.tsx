import {
  CalendarClock,
  ChartColumn,
  CircleDot,
  CircleHelp,
  Moon,
  PanelRight,
  Search,
  Server,
  Settings2,
  Sun,
  TerminalSquare,
} from "lucide-react";
import type { ReactNode } from "react";
import standard from "../../../products/standard.json";
import workbench from "../../../products/workbench.json";
import logo from "../../../src-tauri/icons/128x128.png";
import { ActivityBarIcon } from "../../../src/components/ActivityBarIcon";
import { ResizableSidebar } from "../../../src/components/ResizableSidebar";

const navEntry =
  "activity-bar-item relative isolate flex w-full shrink-0 items-center justify-center";
const taskEntries = [
  { label: "任务列表", icon: CircleDot },
  { label: "Runner", icon: Server },
  { label: "流水线计划", icon: CalendarClock },
  { label: "代码平台连接", icon: Settings2 },
];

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
  children,
}: {
  dark: boolean;
  toggleTheme: () => void;
  children: ReactNode;
}) {
  return (
    <div className="contribution-desktop relative flex h-full w-full flex-col overflow-hidden bg-background text-primary">
      <header className="desktop-titlebar relative z-50 flex h-[var(--app-titlebar-height)] shrink-0 select-none items-center justify-between gap-3 bg-bg-secondary pr-2">
        <div className="flex min-w-0 items-center gap-1.5 text-xs text-muted">
          <img className="size-5 shrink-0" src={logo} alt="" />
          <span>AgentHub</span>
        </div>
        <div className="desktop-command-slot flex h-6 min-w-0 items-center gap-2 rounded-md border border-border-subtle bg-surface/60 px-2 text-xs text-muted">
          <Search className="size-3 shrink-0" />
          <span className="flex-1 truncate text-center">任务</span>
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
          <div
            className="workbench-activity-bar flex shrink-0 flex-col bg-bg-secondary"
            aria-label="工作台活动栏"
          >
            <div className="scrollbar-hide min-h-0 flex-1 overflow-y-auto">
              {standard.sidebar.primary.map((id) => (
                <span
                  className={`${navEntry} ${id === "tasks" ? "activity-bar-item-active text-primary" : "text-muted"}`}
                  key={id}
                  aria-hidden={id !== "tasks"}
                  aria-current={id === "tasks" ? "page" : undefined}
                  aria-label={id === "tasks" ? "任务" : undefined}
                >
                  <WorkbenchIcon id={id} />
                </span>
              ))}
            </div>
            <div className="shrink-0" aria-hidden="true">
              {standard.sidebar.bottom.map((id) => (
                <span className={`${navEntry} text-muted`} key={id}>
                  <WorkbenchIcon id={id} />
                </span>
              ))}
            </div>
          </div>
        </div>
        <div className="workbench-editor-panel relative mr-1 flex min-w-0 flex-1 flex-col overflow-hidden">
          <div className="workbench-page-host flex min-h-0 flex-1 flex-col overflow-hidden p-3">
            <div className="workbench-page-stack flex min-h-0 w-full min-w-0 flex-1 flex-col gap-3">
              <div className="flex min-h-0 min-w-0 flex-1 gap-3">
                <ResizableSidebar
                  storageKey="agent-hub.prototype.contributions.sidebar-width"
                  label="任务"
                  defaultWidth={224}
                  minWidth={146}
                  maxWidth={360}
                  reserveWidth={520}
                  constrainToParent
                  className="contribution-task-sidebar border-r border-border-subtle pr-3"
                >
                  <>
                    <header className="app-sidebar-header pb-2">
                      <h2 className="text-sm font-medium">任务</h2>
                    </header>
                    <div
                      className="flex flex-col gap-1 pt-2 text-xs font-medium text-muted"
                      aria-label="任务导航"
                    >
                      {taskEntries.map(({ label, icon: Icon }) => (
                        <span
                          className="flex h-7 items-center gap-2 rounded-md px-2"
                          key={label}
                        >
                          <Icon size={16} />
                          {label}
                        </span>
                      ))}
                      <span
                        aria-current="page"
                        className="flex h-7 items-center gap-2 rounded-md bg-surface-active px-2 text-primary"
                      >
                        <ChartColumn size={16} />
                        代码贡献
                      </span>
                    </div>
                  </>
                </ResizableSidebar>
                {children}
              </div>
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
