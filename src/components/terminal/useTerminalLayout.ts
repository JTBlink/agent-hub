import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type RefObject,
} from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import * as api from "../../lib/tauri";
import type { Project } from "../../lib/tauri";
import { getErrorMessage } from "../../lib/error";
import {
  readTerminalLayout,
  writeTerminalLayout,
  createTerminalTab,
  terminalScopeKey,
  TERMINAL_PANE_LIMIT,
  isTerminalTabVisible,
  terminalHerdrSession,
  type TerminalLayout,
  type TerminalTab,
} from "../../lib/terminalLayout";
import { removeTerminalPane } from "../../lib/terminalPaneLayout";
import { awaitsWorkspaceSelection, worktreeUrl } from "../../lib/worktreeApi";
import {
  coreWorkspaceTabs,
  DEFAULT_HERDR_SESSION,
  herdrEnabled,
  restoreCoreWorkspaceTabs,
} from "@app/herdr";
import { isHerdrCoreTarget } from "../../integrations/herdr/contracts";
import {
  CORE_SNAPSHOT_INTERVAL_MS,
  type CoreSnapshot,
} from "./useCoreTerminalSync";

export interface TerminalStartupState {
  ready: boolean;
  error: string;
  retry: () => void;
}

/** Reconcile the previous webview's PTYs before creating any restored shells. */
export function useTerminalLayout(
  projects: Project[],
  projectsReady: boolean,
  scope: {
    projectId?: string;
    path?: string;
    initialize: boolean;
    restoreShared?: boolean;
    coreSnapshot: RefObject<CoreSnapshot | null>;
  },
) {
  const {
    projectId,
    path,
    initialize,
    restoreShared = true,
    coreSnapshot,
  } = scope;
  const { t } = useTranslation();
  const errorText = t("terminal.error");
  const location = useLocation();
  const awaitingSelection = awaitsWorkspaceSelection(location);
  const navigate = useNavigate();
  const [saved] = useState(readTerminalLayout);
  const [tabs, setTabs] = useState<TerminalTab[]>([]);
  const [activeIds, setActiveIds] = useState<Record<string, string>>({});
  const [ready, setReady] = useState(false);
  const [startupDestination, setStartupDestination] = useState<string | null>(
    null,
  );
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  const [lastActiveId, rememberActive] = useState(saved.lastActiveId);
  const [initializedScopes, setInitializedScopes] = useState<string[]>([]);
  const scopeKey = terminalScopeKey(projectId, path);
  const [owner, setOwner] = useState(scopeKey);
  const inCheckout = (tab: TerminalTab) =>
    tab.projectId === projectId && tab.worktreePath === path;
  const scopeChanged = ready && !!projectId && !!path && scopeKey !== owner;
  // Release old Core viewers on checkout changes. Legacy TUI clients can be reused.
  // An update queued by the previous checkout can land after the change, so
  // check every render instead of only the one that switches.
  if (ready && projectId && path) {
    const retained = tabs.flatMap((tab) => {
      if (inCheckout(tab)) return [tab];
      const clients = tab.panes.filter(
        (pane) =>
          terminalHerdrSession(tab, pane) &&
          !isHerdrCoreTarget(
            tab.paneAttachments?.[pane]?.target ?? tab.herdrTarget,
          ),
      );
      if (!clients.length) return [];
      return [
        tab.panes.reduce(
          (kept, pane) =>
            clients.includes(pane) ? kept : removeTerminalPane(kept, pane),
          tab,
        ),
      ];
    });
    if (
      retained.length !== tabs.length ||
      retained.some((tab, index) => tab !== tabs[index])
    )
      setTabs(retained);
  }
  if (scopeChanged) {
    setOwner(scopeKey);
    setActiveIds({});
    setInitializedScopes([]);
    rememberActive("");
  }
  const scopedTabs = projectId ? tabs.filter(inCheckout) : tabs;
  const hasVisibleTabs = tabs.some(
    (tab) => inCheckout(tab) && isTerminalTabVisible(tab),
  );
  const freePanes =
    TERMINAL_PANE_LIMIT - tabs.reduce((sum, tab) => sum + tab.panes.length, 0);
  const initializingCheckout =
    initialize &&
    !!projectId &&
    !!path &&
    !hasVisibleTabs &&
    !initializedScopes.includes(scopeKey);
  if (
    ready &&
    !scopeChanged &&
    initialize &&
    hasVisibleTabs &&
    !initializedScopes.includes(scopeKey)
  )
    setInitializedScopes([...initializedScopes, scopeKey]);
  useEffect(() => {
    if (!ready || scopeChanged || !initializingCheckout || !projectId || !path)
      return;
    if (freePanes < 1) return;
    let cancelled = false;
    const start = async () => {
      const recent = coreSnapshot.current;
      // Match the sync polling interval. A cache miss always checks Core before creating a shell.
      const cached =
        restoreShared &&
        herdrEnabled &&
        recent &&
        performance.now() - recent.requestedAt < CORE_SNAPSHOT_INTERVAL_MS
          ? coreWorkspaceTabs(
              recent.value,
              DEFAULT_HERDR_SESSION,
              projectId,
              path,
              undefined,
              freePanes,
            )
          : undefined;
      const existing = cached?.tabId
        ? cached
        : restoreShared && herdrEnabled
          ? await restoreCoreWorkspaceTabs(
              projectId,
              path,
              undefined,
              freePanes,
            )
          : undefined;
      if (cancelled) return;
      const opened = existing?.tabId
        ? existing.tabs
        : [
            createTerminalTab(projectId, undefined, path, {
              source: "workspace",
            }),
          ];
      const selected = existing?.tabId ?? opened[0].id;
      setInitializedScopes((previous) => [...previous, scopeKey]);
      setTabs((previous) => [...previous, ...opened]);
      setActiveIds((previous) => ({ ...previous, [scopeKey]: selected }));
    };
    void start();
    return () => {
      cancelled = true;
    };
  }, [
    ready,
    scopeChanged,
    initializingCheckout,
    projectId,
    path,
    scopeKey,
    freePanes,
    restoreShared,
    coreSnapshot,
  ]);
  const bootstrap = useRef<Promise<TerminalLayout> | null>(null);
  useEffect(() => {
    if (!projectsReady || ready || awaitingSelection) return;
    let cancelled = false;
    if (!bootstrap.current) {
      bootstrap.current = (async () => {
        const sessions = await api.listTerminals();
        const closed = await Promise.allSettled(
          sessions.map((session) =>
            api.closeTerminal(session.id, !!session.core_terminal),
          ),
        );
        const failure = closed.find((result) => result.status === "rejected");
        if (failure?.status === "rejected") {
          const remaining = await api.listTerminals();
          if (
            remaining.some((session) =>
              sessions.some((old) => old.id === session.id),
            )
          )
            throw failure.reason;
        }
        const restored = await Promise.all(
          saved.tabs.map(async (tab) => {
            const project = projects.find(
              (project) => project.id === tab.projectId,
            );
            if (!project) return null;
            try {
              await api.resolveTerminalProject(tab.projectId, tab.worktreePath);
              // Keep local layout as the fallback until the live Core scope is checked.
              const restored = {
                ...tab,
                launches: Object.fromEntries(
                  tab.panes.map((pane) => [pane, { paneId: pane }]),
                ),
                worktreePath: tab.worktreePath ?? project.path,
              };
              delete restored.herdrTarget;
              delete restored.paneAttachments;
              return restored;
            } catch {
              return null;
            }
          }),
        );
        return { ...saved, tabs: restored.filter((tab) => tab !== null) };
      })();
    }
    void bootstrap.current
      .then(async (layout) => {
        if (cancelled) return;
        const previous =
          layout.tabs.find((tab) => tab.id === layout.lastActiveId) ??
          layout.tabs.at(-1);
        // Restore only the entry checkout and prefer its existing Core terminals.
        const entryProject = projectId ?? previous?.projectId;
        const entryPath = path ?? previous?.worktreePath;
        let restoredTabs = layout.tabs.filter(
          (tab) =>
            tab.projectId === entryProject && tab.worktreePath === entryPath,
        );
        const savedTab = saved.tabs.find((tab) => tab.id === previous?.id);
        const core =
          entryProject && entryPath && restoreShared && herdrEnabled
            ? await restoreCoreWorkspaceTabs(
                entryProject,
                entryPath,
                savedTab?.paneAttachments?.[savedTab.activePane],
              )
            : undefined;
        if (cancelled) return;
        if (core?.tabId) restoredTabs = core.tabs;
        setOwner(terminalScopeKey(entryProject, entryPath));
        const restoredIds = new Set(restoredTabs.map((tab) => tab.id));
        setTabs(restoredTabs);
        setActiveIds(
          Object.fromEntries(
            Object.entries(layout.activeIds).filter(([, id]) =>
              restoredIds.has(id),
            ),
          ),
        );
        setError("");
        setReady(true);
        const active =
          restoredTabs.find(
            (tab) => tab.id === (core?.tabId ?? layout.lastActiveId),
          ) ?? restoredTabs.at(-1);
        if (core?.tabId && active)
          setActiveIds({
            [terminalScopeKey(entryProject, entryPath)]: active.id,
          });
        rememberActive(active?.id ?? "");
        if (location.pathname === "/" && active) {
          const destination = worktreeUrl(
            active.projectId,
            active.worktreePath,
          );
          setStartupDestination(destination);
          navigate(destination, {
            replace: true,
          });
        }
      })
      .catch((reason) => {
        if (cancelled) return;
        setError(getErrorMessage(reason, errorText));
        const previous = saved.tabs.find(
          (tab) => tab.id === saved.lastActiveId,
        );
        if (
          location.pathname === "/" &&
          previous &&
          projects.some((project) => project.id === previous.projectId)
        ) {
          navigate(worktreeUrl(previous.projectId, previous.worktreePath), {
            replace: true,
          });
        }
      });
    return () => {
      cancelled = true;
    };
  }, [
    projectId,
    path,
    projects,
    projectsReady,
    ready,
    saved,
    navigate,
    awaitingSelection,
    location.pathname,
    attempt,
    errorText,
    restoreShared,
  ]);

  useLayoutEffect(() => {
    if (ready) writeTerminalLayout({ tabs, activeIds, lastActiveId });
  }, [tabs, activeIds, ready, lastActiveId]);

  const retry = useCallback(() => {
    bootstrap.current = null;
    setError("");
    setAttempt((value) => value + 1);
  }, []);
  const renameTab = (tab: TerminalTab, title: string) =>
    setTabs((items) =>
      items.map((item) =>
        item.id === tab.id
          ? { ...item, title: title.trim() || undefined }
          : item,
      ),
    );
  return {
    tabs,
    scopedTabs,
    setTabs,
    renameTab,
    activeIds,
    setActiveIds,
    ready,
    initializingCheckout,
    startupReady:
      ready &&
      (!startupDestination ||
        `${location.pathname}${location.search}` === startupDestination),
    error,
    rememberActive,
    retry,
  };
}
