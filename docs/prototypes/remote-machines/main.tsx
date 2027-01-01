import { mockIPC } from "@tauri-apps/api/mocks";
import { createInstance } from "i18next";
import { ChevronRight, History, Moon, Sun, TerminalSquare } from "lucide-react";
import { useState } from "react";
import { createRoot } from "react-dom/client";
import { I18nextProvider } from "react-i18next";
import standard from "../../../products/standard.json";
import workbench from "../../../products/workbench.json";
import brand from "../../../src-tauri/icons/128x128.png";
import { SidebarVisibilityContext } from "../../../src/hooks/sidebarVisibility";
import { ApplicationTools } from "../toolbox/ApplicationTools";
import { SkillIcon } from "../../../src/components/SkillIcon";
import { ApplicationExecutions } from "../../../src/features/applications/ApplicationExecutions";
import { ApplicationManager } from "../../../src/features/applications/ApplicationManager";
import { applications } from "../../../src/i18n/zh.json";
import { createDemoIpc } from "./demo";
import "@vscode/codicons/dist/codicon.css";
import "./prototype.css";

const initialDark =
  new URLSearchParams(location.search).get("theme") !== "light";
document.documentElement.classList.toggle("dark", initialDark);
mockIPC(createDemoIpc());

const i18n = createInstance();
await i18n.init({
  lng: "zh",
  interpolation: { escapeValue: false },
  resources: { zh: { translation: { applications } } },
});

function ActivityIcon({ id }: { id: string }) {
  if (id === "herdr")
    return <TerminalSquare className="activity-bar-icon" aria-hidden="true" />;
  if (id === "skills") return <SkillIcon className="activity-bar-icon" />;
  if (!Object.hasOwn(workbench.modules, id)) return null;
  const module = workbench.modules[id as keyof typeof workbench.modules];
  return "icon" in module ? (
    <span
      className={`codicon codicon-${module.icon} activity-bar-icon`}
      aria-hidden="true"
    />
  ) : null;
}

function ActivityBar({
  panelOpen,
  onToggle,
}: {
  panelOpen: boolean;
  onToggle: () => void;
}) {
  const item =
    "activity-bar-item relative isolate flex w-full shrink-0 items-center justify-center";
  return (
    <div className="flex h-full shrink-0 pr-1">
      <nav
        className="workbench-activity-bar flex shrink-0 select-none flex-col bg-bg-secondary"
        aria-label="工作台导航"
      >
        <div className="prototype-activity-primary min-h-0 flex-1 overflow-y-auto scrollbar-hide">
          {standard.sidebar.primary.map((id) =>
            id === "toolbox" ? (
              <button
                type="button"
                key={id}
                className={`${item} activity-bar-item-active text-primary outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent`}
                onClick={onToggle}
                aria-expanded={panelOpen}
                aria-controls="applications-sidebar"
                title="工具箱"
                aria-label="工具箱"
                aria-current="page"
              >
                <ActivityIcon id={id} />
              </button>
            ) : (
              <span
                className={`${item} text-muted`}
                key={id}
                aria-hidden="true"
              >
                <ActivityIcon id={id} />
              </span>
            ),
          )}
        </div>
        <div className="shrink-0" aria-hidden="true">
          {standard.sidebar.bottom.map((id) => (
            <span key={id} className={`${item} text-muted`}>
              <ActivityIcon id={id} />
            </span>
          ))}
        </div>
      </nav>
    </div>
  );
}

export function Prototype() {
  const [dark, setDark] = useState(initialDark);
  const [showExecutions, setShowExecutions] = useState(false);
  const [panelOpen, setPanelOpen] = useState(true);
  const [routeSidebarContainer, setRouteSidebarContainer] =
    useState<HTMLDivElement | null>(null);
  return (
    <div className="flex size-full min-h-0 flex-col overflow-hidden">
      <header className="flex h-[42px] shrink-0 select-none items-center gap-2.5 border-b border-border-subtle bg-bg-secondary px-4">
        <div className="flex items-center gap-2 font-semibold">
          <img src={brand} className="size-7" alt="" />
          AgentHub
        </div>
        <ChevronRight size={14} className="text-muted" aria-hidden="true" />
        <span>{applications.title}</span>
        <span className="ml-auto text-xs text-muted">交互原型 · 模拟数据</span>
        <button
          type="button"
          className="app-button-ghost shrink-0 rounded p-1"
          aria-label={applications.openExecutions}
          title={applications.openExecutions}
          onClick={() => setShowExecutions(true)}
        >
          <History size={15} aria-hidden="true" />
        </button>
        <button
          type="button"
          className="app-button-ghost shrink-0 rounded p-1"
          aria-label={dark ? "切换浅色" : "切换深色"}
          onClick={() => {
            document.documentElement.classList.toggle("dark", !dark);
            setDark(!dark);
          }}
        >
          {dark ? (
            <Sun size={14} aria-hidden="true" />
          ) : (
            <Moon size={14} aria-hidden="true" />
          )}
        </button>
      </header>
      <div className="flex min-h-0 flex-1 overflow-hidden">
        <ActivityBar
          panelOpen={panelOpen}
          onToggle={() => {
            if (showExecutions) setShowExecutions(false);
            else setPanelOpen(!panelOpen);
          }}
        />
        <div
          className="workbench-sidebar-panel prototype-sidebar mr-1 flex min-h-0 shrink-0 flex-col"
          id="applications-sidebar"
          hidden={!panelOpen || showExecutions}
        >
          <h2 className="app-sidebar-header flex h-9 shrink-0 items-center px-3 text-xs font-semibold text-secondary">
            工具箱
          </h2>
          <ApplicationTools />
          <div
            ref={setRouteSidebarContainer}
            className="flex min-h-0 flex-1 flex-col"
          />
        </div>
        <div
          id="applications"
          className="workbench-editor-panel relative mr-1 flex min-w-0 flex-1 flex-col overflow-hidden"
        >
          <div className="workbench-page-host workbench-page-scroll min-h-0 flex-1 overflow-y-auto p-3">
            <div className="workbench-page-stack flex min-h-full w-full min-w-0 flex-col gap-3">
              <SidebarVisibilityContext.Provider
                value={{
                  routeSidebarContainer,
                  resourcePanelVisible: panelOpen,
                  setResourcePanelVisible: () => {},
                }}
              >
                {showExecutions ? (
                  <ApplicationExecutions
                    back={() => setShowExecutions(false)}
                  />
                ) : (
                  <ApplicationManager />
                )}
              </SidebarVisibilityContext.Provider>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

createRoot(document.getElementById("root")!).render(
  <I18nextProvider i18n={i18n}>
    <Prototype />
  </I18nextProvider>,
);
