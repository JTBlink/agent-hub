import {
  useEffect,
  useRef,
  type RefObject,
  type Dispatch,
  type SetStateAction,
} from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import {
  herdrNavigation,
  type HerdrOpenedWorkspace,
} from "../lib/herdrControlApi";
import {
  terminalScopeKey,
  type TerminalTab as Tab,
} from "../../../lib/terminalLayout";
import { attachHerdrWorkspaceTabs, findHerdrClient } from "./herdrClientTabs";
import { terminalLaunchState } from "../../../lib/terminalApi";
import type { PaneControl } from "../../../components/terminal/TerminalPane";

/** Automatic attachment may replace only a verified, untouched plain shell. */
async function reusableShell(
  tab: Tab | undefined,
  control: PaneControl | undefined,
  request: HerdrOpenedWorkspace,
  isCurrent: () => boolean,
) {
  if (
    !tab ||
    !control ||
    tab.projectId !== request.project_id ||
    tab.worktreePath !== request.path ||
    tab.panes.length !== 1 ||
    tab.agent ||
    tab.nativeAgent ||
    tab.scriptPath ||
    tab.development ||
    tab.nativeTask ||
    tab.context ||
    tab.previewPageId ||
    tab.herdrTarget ||
    tab.herdrSession ||
    tab.paneAttachments?.[tab.activePane] ||
    control.coreTerminal ||
    control.inputRevision() !== 0
  )
    return;
  try {
    const state = await terminalLaunchState(control.sessionId);
    if (
      isCurrent() &&
      state.ready &&
      !state.herdr_active &&
      control.inputRevision() === 0
    )
      return { tab, pane: tab.activePane };
  } catch {
    // Uncertain shells remain intact; only a verified idle pane is reusable.
  }
}

/**
 * Router updates render as transitions, so a newer navigation can already own
 * the browser entry while this one is still on screen.
 */
function navigationSuperseded(key: string) {
  const entry: unknown = window.history.state;
  return (
    typeof entry === "object" &&
    entry !== null &&
    "key" in entry &&
    typeof entry.key === "string" &&
    entry.key !== key
  );
}

interface Options {
  ready: boolean;
  visible: boolean;
  projectId?: string;
  path?: string;
  tabs: RefObject<Tab[]>;
  activeId?: string;
  controls?: RefObject<Map<string, PaneControl>>;
  setTabs: Dispatch<SetStateAction<Tab[]>>;
  setActiveIds: Dispatch<SetStateAction<Record<string, string>>>;
  rememberActive: (id: string) => void;
  initializedRef: RefObject<boolean>;
  onError: (error: string) => void;
  onSelectTerminal?: () => void;
}
/** Consume each explicit attachment once and reuse its existing terminal clients. */
export function useHerdrAttachment({
  ready,
  visible,
  projectId,
  path,
  tabs,
  activeId,
  controls,
  setTabs,
  setActiveIds,
  rememberActive,
  initializedRef,
  onError,
  onSelectTerminal,
}: Options) {
  const { t } = useTranslation();
  const location = useLocation();
  const navigate = useNavigate();
  const scopeKey = terminalScopeKey(projectId, path);
  const consumedHerdr = useRef("");
  useEffect(() => {
    const request = herdrNavigation(location.state);
    if (
      !request ||
      !ready ||
      !visible ||
      consumedHerdr.current === location.key ||
      // Attaching now would replace the newer destination with this one.
      navigationSuperseded(location.key)
    )
      return;
    if (request.project_id !== projectId || request.path !== path) {
      consumedHerdr.current = location.key;
      onError(t("herdr.scopeChanged"));
      return;
    }
    let cancelled = false;
    const attach = async () => {
      const findOwner = (values: Tab[], opened: HerdrOpenedWorkspace) =>
        values
          .filter(
            (tab) =>
              tab.projectId === opened.project_id &&
              tab.worktreePath === opened.path,
          )
          .map((tab) => ({
            tab,
            pane: tab.panes.find((id) => {
              const identity = controls?.current.get(id)?.coreTerminal;
              return (
                identity?.session === opened.target.session &&
                identity.pane_id === opened.target.pane_id &&
                identity.terminal_id === opened.target.terminal_id
              );
            }),
          }))
          .find(
            (client): client is { tab: Tab; pane: string } =>
              client.pane !== undefined,
          );
      const owner = findOwner(tabs.current, request);
      const existing = findHerdrClient(
        tabs.current,
        request.target.session,
        request.target,
      );
      const shell = tabs.current.find((tab) => tab.id === activeId);
      const control = shell
        ? controls?.current.get(shell.activePane)
        : undefined;
      const preferred =
        owner || existing
          ? undefined
          : await reusableShell(
              shell,
              control,
              request,
              () =>
                !cancelled &&
                !!shell &&
                controls?.current.get(shell.activePane) === control,
            );
      if (cancelled || navigationSuperseded(location.key)) return;
      consumedHerdr.current = location.key;
      const { workspaceTabs, warning, ...opened } = request;
      const reserved = new Map<string, { tab: Tab; pane: string }>();
      const apply = (values: Tab[]) =>
        attachHerdrWorkspaceTabs(
          values,
          opened,
          workspaceTabs,
          findOwner,
          preferred,
          reserved,
        );
      const { tabId } = apply(tabs.current);
      if (!tabId) {
        onError(t("worktree.terminalLimit"));
        return;
      }
      setTabs((previous) => apply(previous).tabs);
      setActiveIds((previous) => ({ ...previous, [scopeKey]: tabId }));
      rememberActive(tabId);
      initializedRef.current = true;
      onError(warning ?? "");
      onSelectTerminal?.();
      navigate(`${location.pathname}${location.search}`, {
        replace: true,
        state: { preserveSidebar: true },
      });
    };
    void attach();
    return () => {
      cancelled = true;
    };
  }, [
    ready,
    visible,
    location.key,
    location.state,
    location.pathname,
    location.search,
    projectId,
    path,
    scopeKey,
    setTabs,
    setActiveIds,
    rememberActive,
    navigate,
    onSelectTerminal,
    t,
    initializedRef,
    onError,
    tabs,
    activeId,
    controls,
  ]);
}
