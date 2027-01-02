import {
  useState,
  useEffect,
  useId,
  useContext,
  useRef,
  useLayoutEffect,
} from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { PanelLeftClose } from "lucide-react";
import { useTranslation } from "react-i18next";
import { cn } from "../utils";
import { useApp } from "../context/AppContext";
import { ResizableSidebar } from "./ResizableSidebar";
import {
  SidebarVisibilityContext,
  WorkspaceDirectoryContext,
} from "../hooks/sidebarVisibility";
import { RemoveProjectDialog } from "./worktree/RemoveProjectDialog";
import { useSidebarSections } from "../hooks/useSidebarSections";
import { SidebarAgentWorkspaces } from "./SidebarAgentWorkspaces";
import { ProjectSwitcher } from "./worktree/ProjectSwitcher";
import { SidebarSkillGroups } from "./SidebarSkillGroups";
import { SidebarProjectFiles } from "./worktree/SidebarProjectFiles";
import { activeSidebarPanel, type SidebarPanel } from "../lib/sidebarSections";
import { projectWorkspaceRoute, worktreeUrl } from "../lib/worktreeApi";
import { useAgentPageContext } from "../hooks/useAgentSidebar";
import { WorkspaceSearch } from "./search/WorkspaceSearch";
import { ToolboxSidebar } from "../features/toolbox/Toolbox";
import { SidebarActivityBar } from "./SidebarActivityBar";
import { cachedProjectWorktrees } from "../hooks/useProjectWorktrees";
import { useActiveWorkspace } from "../hooks/useActiveWorkspace";
import { useGitChangeCount } from "../hooks/useGitChangeCount";
import { featureModules } from "@app/features";
import {
  matchesWorkbenchShortcut,
  useWorkbench,
  workbenchModules,
} from "../app/product/workbench";

import { useSidebarPreferences } from "../app/product/sidebarPreferences";

const PANEL_STORAGE_KEY = "agent-hub:sidebar-panel-open";

export function Sidebar() {
  const { sidebar, layout, shortcuts } = useWorkbench();
  const { overrides, visiblePrimary } = useSidebarPreferences();
  const firstWorkspaceEntry = visiblePrimary.find(
    (id) =>
      id === "projects" ||
      featureModules.some(
        (feature) => feature.id === id && feature.sidebar.workspace,
      ),
  );
  const workspacePanel =
    featureModules.find(
      (feature) =>
        feature.id === firstWorkspaceEntry && feature.sidebar.workspace,
    )?.sidebar.id ?? "projects";
  const defaultEntry = featureModules.find(
    (feature) => feature.sidebar.id === sidebar.defaultPanel,
  );
  const defaultPanel =
    overrides.get(defaultEntry?.id ?? sidebar.defaultPanel) === "hide"
      ? workspacePanel
      : sidebar.defaultPanel;
  const { t } = useTranslation();
  const location = useLocation();
  const navigate = useNavigate();
  const remotePage = location.pathname.startsWith("/herdr/remote/");
  const localPage = !!projectWorkspaceRoute(location.pathname, location.search);
  const lastRemote = useRef<string | undefined>(undefined);
  useLayoutEffect(() => {
    if (remotePage) lastRemote.current = location.pathname + location.search;
    else if (localPage || location.pathname === "/terminal")
      lastRemote.current = undefined;
  }, [location.pathname, location.search, remotePage, localPage]);
  const preserveSidebar = location.state?.preserveSidebar === true;
  const {
    projects,
    tools,
    appUpdate,
    closeSkillDetail,
    setViewedSkillGroupId,
    setViewingUngrouped,
  } = useApp();
  const { project: activeProject, path: activePath } =
    useActiveWorkspace(projects);
  const gitChanges = useGitChangeCount(activeProject?.id, activePath);
  const panelId = useId();
  const sidebarVisibility = useContext(SidebarVisibilityContext);
  const setResourcePanelVisible = sidebarVisibility?.setResourcePanelVisible;
  const setRouteSidebarContainer = sidebarVisibility?.setRouteSidebarContainer;
  const setGitSidebarVisible = sidebarVisibility?.setGitSidebarVisible;
  const [gitSidebarState, setGitSidebarState] = useState({
    routeKey: location.key,
    open: true,
  });
  const gitSidebarOpen =
    gitSidebarState.routeKey !== location.key || gitSidebarState.open;
  useEffect(() => {
    setGitSidebarVisible?.(gitSidebarOpen);
  }, [gitSidebarOpen, setGitSidebarVisible]);
  const [panelWidth, setPanelWidth] = useState(layout.sidebarWidth);
  const [panelOpen, setPanelOpen] = useState(() => {
    try {
      return localStorage.getItem(PANEL_STORAGE_KEY) !== "false";
    } catch {
      return true;
    }
  });
  const [panelSelection, setPanelSelection] = useState({
    routeKey: location.key,
    panel:
      activeSidebarPanel(location.pathname, workspacePanel) ?? defaultPanel,
    manual: false,
  });
  const routePanel = activeSidebarPanel(location.pathname, workspacePanel);
  if (panelSelection.routeKey !== location.key) {
    const keepPanel =
      preserveSidebar ||
      (location.state?.preserveSidebar !== false &&
        panelSelection.panel === "search" &&
        location.pathname.startsWith("/project/"));
    setPanelSelection({
      routeKey: location.key,
      panel: keepPanel ? panelSelection.panel : (routePanel ?? defaultPanel),
      manual: keepPanel,
    });
  } else if (
    !panelSelection.manual &&
    panelSelection.panel !== (routePanel ?? defaultPanel)
  ) {
    setPanelSelection({ ...panelSelection, panel: routePanel ?? defaultPanel });
  }
  const selectedPanel = panelSelection.panel;
  const [searchOpened, setSearchOpened] = useState(false);
  const [openedFeatures, setOpenedFeatures] = useState<string[]>([
    defaultPanel,
  ]);
  if (!openedFeatures.includes(defaultPanel))
    setOpenedFeatures([...openedFeatures, defaultPanel]);
  const sharedDirectory =
    selectedPanel === "agent-team" &&
    !!sidebarVisibility?.workspaceEntry &&
    featureModules.some((f) => f.sidebar.id === "herdr");
  const selectedFeature = featureModules.find(
    (feature) => feature.sidebar.id === selectedPanel,
  );
  const toolboxPanel = selectedPanel === "toolbox";
  const fleetMonitorPanel = selectedPanel === "fleet-monitor";
  const routeOwned =
    selectedPanel === "agent-team" ||
    selectedPanel === "automation" ||
    selectedPanel === "workflows" ||
    toolboxPanel ||
    fleetMonitorPanel ||
    selectedPanel === "contributions"
      ? workbenchModules[selectedPanel]
      : undefined;
  const showWorkspaceSections =
    selectedPanel === "projects" || selectedPanel === "skills";
  const panelTitle = t(
    selectedFeature
      ? selectedFeature.sidebar.labelKey
      : routeOwned
        ? routeOwned.label
        : selectedPanel === "search"
          ? "workspaceSearch.title"
          : selectedPanel === "projects"
            ? "sidebar.projects"
            : "sidebar.skillPanel",
  );
  const hidePanelLabel = t(
    selectedPanel === "automation"
      ? "automation.hideDevices"
      : toolboxPanel
        ? "toolbox.hide"
        : fleetMonitorPanel
          ? "fleetMonitor.hideSidebar"
          : selectedPanel === "contributions" || selectedPanel === "workflows"
            ? `${selectedPanel}.hideSidebar`
            : "sidebar.hideSkillPanel",
  );
  const [searchFocusRequest, setSearchFocusRequest] = useState(0);
  const panelVisible =
    panelOpen && (routePanel !== null || panelSelection.manual);
  useEffect(() => {
    setResourcePanelVisible?.(panelVisible);
  }, [setResourcePanelVisible, panelVisible]);
  useAgentPageContext(
    () => ({
      id: `navigation:${selectedPanel}:${activeProject?.id ?? ""}`,
      title: panelTitle,
      workspace:
        activeProject && activePath
          ? { projectId: activeProject.id, path: activePath }
          : undefined,
      fields: [
        { label: t("agentSidebar.project"), value: activeProject?.name },
        { label: t("agentSidebar.directory"), value: activePath },
      ],
    }),
    {
      enabled:
        panelVisible &&
        (panelSelection.manual || !!selectedFeature) &&
        (showWorkspaceSections || Boolean(selectedFeature?.sidebar.workspace)),
      priority: -1,
    },
  );
  const togglePanel = () => {
    const next = !panelOpen;
    setPanelOpen(next);
    try {
      localStorage.setItem(PANEL_STORAGE_KEY, String(next));
    } catch {
      // Keep navigation usable when browser storage is unavailable.
    }
  };
  const selectPanel = (
    panel: SidebarPanel,
    mode: "toggle" | "open" = "toggle",
  ) => {
    const switchToWorkspace =
      mode === "toggle" &&
      ((location.pathname === "/settings" && panel !== "skills") ||
        (featureModules.find((feature) => feature.sidebar.id === panel)?.sidebar
          .workspace &&
          location.pathname !== "/terminal" &&
          !remotePage &&
          !localPage));
    const needsSpace =
      panel === "herdr" &&
      !remotePage &&
      (!activeProject ||
        cachedProjectWorktrees(activeProject.id).some(
          (tree) =>
            tree.path === (activePath ?? activeProject.path) && !tree.available,
        ));
    if (
      mode === "toggle" &&
      selectedPanel === panel &&
      panelVisible &&
      !(needsSpace && activeProject)
    ) {
      togglePanel();
      return;
    }
    if (panel === "skills") {
      closeSkillDetail();
      setViewedSkillGroupId("");
      setViewingUngrouped(false);
      if (location.pathname !== "/my-skills") navigate("/my-skills");
    }
    if (panel === "search") {
      setSearchOpened(true);
      setSearchFocusRequest((value) => value + 1);
    }
    if (featureModules.some((feature) => feature.sidebar.id === panel)) {
      setOpenedFeatures((opened) =>
        opened.includes(panel) ? opened : [...opened, panel],
      );
    }
    setPanelSelection({ routeKey: location.key, panel, manual: true });
    setPanelOpen(true);
    if (mode === "toggle" && panel === "herdr" && lastRemote.current) {
      if (!remotePage)
        navigate(lastRemote.current, { state: { preserveSidebar: true } });
    } else if (mode === "toggle" && needsSpace && !switchToWorkspace) {
      navigate(location.pathname + location.search, {
        replace: true,
        state: {
          ...location.state,
          preserveSidebar: true,
          openFirstSpace: true,
        },
      });
    } else if (switchToWorkspace) {
      navigate(
        activeProject && activePath
          ? worktreeUrl(activeProject.id, activePath)
          : "/terminal",
        { state: { preserveSidebar: true, openFirstSpace: panel === "herdr" } },
      );
    } else if (
      panel === "projects" &&
      !location.pathname.startsWith("/project/")
    ) {
      if (activeProject && activePath)
        navigate(worktreeUrl(activeProject.id, activePath), {
          state: { preserveSidebar: true },
        });
    }
    try {
      localStorage.setItem(PANEL_STORAGE_KEY, "true");
    } catch {
      /* Keep navigation available without storage. */
    }
  };
  const selectRequestedPanel = useRef(selectPanel);
  useLayoutEffect(() => {
    selectRequestedPanel.current = selectPanel;
  });
  const panelRequest = sidebarVisibility?.panelRequest;
  useEffect(() => {
    if (
      panelRequest &&
      ([
        "projects",
        "search",
        "skills",
        "agent-team",
        "automation",
        "workflows",
        "toolbox",
        "fleet-monitor",
        "contributions",
      ].includes(panelRequest.panel) ||
        featureModules.some(
          (feature) => feature.sidebar.id === panelRequest.panel,
        ))
    ) {
      selectRequestedPanel.current(
        panelRequest.panel,
        panelRequest.mode ?? "open",
      );
    }
  }, [panelRequest]);
  const [deleteProjectTarget, setDeleteProjectTarget] = useState<{
    id: string;
    name: string;
  } | null>(null);
  const { expandedSection, toggleSection } = useSidebarSections(
    location.pathname,
    preserveSidebar,
  );

  useEffect(() => {
    document.documentElement.style.setProperty(
      "--app-sidebar-width",
      panelVisible
        ? `calc(${panelWidth + 4}px + var(--app-activitybar-width))`
        : location.pathname === "/git" || location.pathname === "/settings"
          ? "var(--app-activitybar-width)"
          : "calc(var(--app-activitybar-width) + 4px)",
    );
    return () => {
      document.documentElement.style.setProperty("--app-sidebar-width", "0px");
    };
  }, [panelVisible, panelWidth, location.pathname]);

  useEffect(() => {
    const openSearch = (event: Event) => {
      if (
        event instanceof KeyboardEvent &&
        !matchesWorkbenchShortcut(event, shortcuts.search)
      )
        return;
      event.preventDefault();
      setSearchOpened(true);
      setSearchFocusRequest((value) => value + 1);
      setPanelSelection({
        routeKey: location.key,
        panel: "search",
        manual: true,
      });
      setPanelOpen(true);
      try {
        localStorage.setItem(PANEL_STORAGE_KEY, "true");
      } catch {
        /* Session state still works. */
      }
    };
    window.addEventListener("keydown", openSearch);
    window.addEventListener("workspace-search-open", openSearch);
    return () => {
      window.removeEventListener("keydown", openSearch);
      window.removeEventListener("workspace-search-open", openSearch);
    };
  }, [location.key, shortcuts.search]);

  const routeContent = routeOwned && (
    <div
      ref={setRouteSidebarContainer}
      className="flex min-h-0 flex-1 flex-col"
    />
  );
  return (
    <>
      <div
        className={cn(
          "workbench-sidebar-group relative z-10 flex h-full shrink-0 select-none",
          (panelVisible ||
            (location.pathname !== "/git" &&
              location.pathname !== "/settings")) &&
            "pr-1",
        )}
      >
        <SidebarActivityBar
          gitChanges={gitChanges}
          gitSidebarOpen={gitSidebarOpen && !panelVisible}
          onSelectGit={() => {
            setGitSidebarState({
              routeKey: location.key,
              open: panelVisible || !gitSidebarOpen,
            });
            setPanelSelection((selection) => ({ ...selection, manual: false }));
          }}
          panelOpen={panelVisible}
          panelId={panelId}
          selectedPanel={
            sharedDirectory && !visiblePrimary.includes("agent-team")
              ? "herdr"
              : selectedPanel
          }
          manualSelection={panelSelection.manual}
          onSelectPanel={selectPanel}
          updateVersion={
            appUpdate?.has_update ? appUpdate.latest_version : undefined
          }
        />
        <ResizableSidebar
          storageKey="agent-hub:sidebar-width"
          defaultWidth={
            sharedDirectory
              ? layout.sidebarWidth
              : (routeOwned?.panelWidth ?? layout.sidebarWidth)
          }
          label={panelTitle}
          reserveWidth={360}
          onWidthChange={setPanelWidth}
          id={panelId}
          hidden={!panelVisible}
          className="workbench-sidebar-panel"
        >
          {selectedPanel !== "agent-team" &&
            selectedPanel !== "automation" &&
            (routeOwned || selectedPanel === "skills") && (
              <header className="app-sidebar-header flex h-9 items-center justify-between gap-1 px-3">
                <h2 className="truncate text-xs font-semibold text-secondary">
                  {panelTitle}
                </h2>
                <div className="flex shrink-0 items-center gap-1">
                  <button
                    type="button"
                    onClick={() => {
                      togglePanel();
                      document
                        .querySelector<HTMLElement>(
                          `[data-sidebar-panel="${selectedPanel}"]`,
                        )
                        ?.focus();
                    }}
                    title={hidePanelLabel}
                    aria-label={hidePanelLabel}
                    className="app-button-ghost shrink-0 rounded p-1"
                  >
                    <PanelLeftClose className="h-3.5 w-3.5" />
                  </button>
                </div>
              </header>
            )}
          <div hidden={selectedPanel !== "projects"} className="shrink-0">
            <ProjectSwitcher onRemove={setDeleteProjectTarget} />
          </div>
          <div
            hidden={selectedPanel !== "search"}
            className={cn(
              "min-h-0 flex-1 flex-col",
              selectedPanel === "search" ? "flex" : "hidden",
            )}
          >
            {searchOpened && (
              <WorkspaceSearch
                focusRequest={searchFocusRequest}
                active={panelVisible && selectedPanel === "search"}
                onHide={() => {
                  togglePanel();
                  document
                    .querySelector<HTMLButtonElement>(
                      'button[data-sidebar-panel="search"]',
                    )
                    ?.focus();
                }}
              />
            )}
          </div>
          {sharedDirectory ? null : toolboxPanel ? (
            <ToolboxSidebar>{routeContent}</ToolboxSidebar>
          ) : (
            routeContent
          )}
          {featureModules.map((feature) => {
            const Panel = feature.sidebar.component;
            const directory = sharedDirectory && feature.sidebar.id === "herdr";
            const selected = directory || selectedPanel === feature.sidebar.id;
            return (
              <div
                key={feature.id}
                hidden={!selected}
                className={cn(
                  "min-h-0 flex-1 flex-col",
                  selected ? "flex" : "hidden",
                )}
              >
                {(directory || openedFeatures.includes(feature.sidebar.id)) && (
                  <WorkspaceDirectoryContext.Provider
                    value={
                      directory &&
                      location.pathname !== workbenchModules.messages.path
                        ? routeContent
                        : null
                    }
                  >
                    <Panel
                      active={panelVisible && selected}
                      request={
                        panelRequest?.panel === feature.sidebar.id
                          ? panelRequest
                          : undefined
                      }
                    />
                  </WorkspaceDirectoryContext.Provider>
                )}
              </div>
            );
          })}
          <div
            hidden={!showWorkspaceSections}
            className={cn(
              "min-h-0 flex-1 overflow-y-auto overflow-x-hidden pb-2",
              !showWorkspaceSections && "hidden",
            )}
          >
            <div hidden={selectedPanel !== "projects"}>
              <SidebarProjectFiles changes={gitChanges} />
            </div>
            <div hidden={selectedPanel !== "skills"}>
              <SidebarSkillGroups
                isOpen={expandedSection === "skills"}
                onToggle={() => toggleSection("skills")}
              />
              <SidebarAgentWorkspaces
                tools={tools}
                isOpen={expandedSection === "agents"}
                onToggle={() => toggleSection("agents")}
              />
            </div>
          </div>
        </ResizableSidebar>
      </div>

      <RemoveProjectDialog
        project={deleteProjectTarget}
        onClose={() => setDeleteProjectTarget(null)}
      />
    </>
  );
}
