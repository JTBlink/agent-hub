import {
  useLayoutEffect,
  useRef,
  type Dispatch,
  type RefObject,
  type SetStateAction,
} from "react";
import { useTranslation } from "react-i18next";
import {
  DEFAULT_HERDR_SESSION,
  getHerdrSnapshot,
  lookupHerdrPane,
  herdrEnabled,
  runHerdrAction,
} from "@app/herdr";
import {
  HERDR_AGENT_DONE,
  HERDR_AGENT_IDLE,
  HERDR_AGENT_WORKING,
  HERDR_CORE_VERSION,
  HERDR_MARK_SEEN,
  herdrTarget,
  herdrDirectoryKey,
  sameHerdrPane,
  type HerdrPane,
  type HerdrOpenedWorkspace,
} from "../../integrations/herdr/contracts";
import { getErrorMessage } from "../../lib/error";
import type { HerdrAgent } from "../../lib/terminalAgents";
import { submitTerminalAgentPrompt } from "../../lib/terminalApi";
import {
  isCodexGoal,
  type ShortcutIntent,
  type ToolbarEntry,
} from "../../lib/terminalToolbar";
import {
  createTerminalTab,
  type TerminalOrigin,
  type TerminalTab,
} from "../../lib/terminalLayout";
import type { PaneControl } from "./TerminalPane";
import { terminalHandoff } from "./terminalHandoff";
import { terminalPaneProps } from "./terminalPaneProps";
import { useDedicatedTerminalShortcut } from "./useDedicatedTerminalShortcut";
import { useExternalTerminalShortcut } from "./useExternalTerminalShortcut";

const AGENT_NOT_READY_KEY = "terminalToolbar.agentNotReady";

export function useTerminalTabCreation({
  target,
  path,
  coreSession,
  canAdd,
  ready,
  activeTarget,
  activeTab,
  tabs,
  controls,
  initialized,
  onSelectTerminal,
  openHerdrTerminal,
  closeForHandoff,
  setTabs,
  setActiveId,
  onError,
}: {
  target: string;
  path?: string;
  coreSession?: string;
  canAdd: boolean;
  ready: boolean;
  activeTarget: RefObject<PaneControl | null>;
  activeTab?: TerminalTab;
  tabs: RefObject<TerminalTab[]>;
  controls: RefObject<Map<string, PaneControl>>;
  initialized: RefObject<boolean>;
  onSelectTerminal?: () => void;
  closeForHandoff: (tab: TerminalTab, pane: string) => Promise<boolean>;
  openHerdrTerminal: (opened: HerdrOpenedWorkspace) => void;
  setTabs: Dispatch<SetStateAction<TerminalTab[]>>;
  setActiveId: (id: string) => void;
  onError: (message: string) => void;
}) {
  const { t } = useTranslation();
  const launching = useRef(false);
  const selectedTab = useRef(activeTab);
  useLayoutEffect(() => {
    selectedTab.current = activeTab;
    return () => {
      selectedTab.current = undefined;
    };
  }, [activeTab]);
  const focusedPane = () => {
    const control = activeTarget.current;
    return control?.ownsFocus(document.activeElement) ? control : undefined;
  };
  const reveal = (tab: TerminalTab) => {
    onSelectTerminal?.();
    setActiveId(tab.id);
  };
  const open = (tab: TerminalTab, inheritSelection = true) => {
    const current = selectedTab.current;
    if (inheritSelection && tab.agent && current) {
      const pane = current.activePane;
      const selected = terminalPaneProps(current, pane);
      const source =
        controls.current.get(pane)?.coreTerminal ??
        selected.herdrTarget ??
        current.herdrTab?.target;
      const launch = tab.quickLaunch;
      const session =
        launch?.kind === "agent" ? launch.core_session : tab.agentCoreSession;
      if (
        source?.pane_id.startsWith("hc:") &&
        (!session || source.session === session) &&
        selected.projectId === tab.projectId &&
        herdrDirectoryKey(selected.worktreePath) ===
          herdrDirectoryKey(tab.worktreePath)
      ) {
        tab.quickLaunch = {
          kind: "agent",
          agent: tab.agent,
          scheme_id: tab.launchSchemeId,
          ...(launch?.kind === "agent" && launch),
          core_session: source.session,
          source_pane: {
            pane_id: source.pane_id,
            terminal_id: source.terminal_id,
          },
        };
      }
    }
    initialized.current = true;
    setTabs((previous) => [...previous, tab]);
    reveal(tab);
  };
  const canOpen = useRef(canAdd);
  useLayoutEffect(() => {
    canOpen.current = canAdd;
  }, [canAdd]);
  const runDedicated = useDedicatedTerminalShortcut({
    projectId: target,
    path,
    tabs,
    controls,
    open,
    reveal,
    attach: openHerdrTerminal,
    canAdd: () => canOpen.current,
    onError,
  });
  const handoff = async (
    source: TerminalTab,
    pane: string,
    agent: HerdrAgent,
  ) => {
    const control = controls.current.get(pane);
    if (launching.current) return;
    if (!control) return onError(t(AGENT_NOT_READY_KEY));
    launching.current = true;
    onError("");
    const current = () =>
      controls.current.get(pane) === control &&
      tabs.current.find(
        (item) => item.id === source.id && item.panes.includes(pane),
      );
    try {
      const tab = await terminalHandoff(source, pane, control, agent);
      const liveSource = current();
      if (!liveSource) return;
      if (!canOpen.current) return onError(t("worktree.terminalLimit"));
      if (await closeForHandoff(liveSource, pane)) open(tab, false);
    } catch {
      if (current()) onError(t("terminal.handoffUnavailable"));
    } finally {
      launching.current = false;
    }
  };
  const add = (
    agent?: HerdrAgent,
    schemeId?: string,
    schemeName?: string,
    requireCore = false,
    origin: TerminalOrigin = { source: "menu" },
  ) => {
    if (!canAdd) return;
    const tab = createTerminalTab(target, undefined, path, origin);
    tab.agent = agent;
    if (agent)
      tab.agentCoreSession =
        coreSession ?? (requireCore ? DEFAULT_HERDR_SESSION : undefined);
    tab.launchSchemeId = schemeId;
    tab.launchSchemeName = schemeName;
    open(tab);
  };
  const repeatShortcut = async (
    entry: ToolbarEntry,
    launch: Exclude<ShortcutIntent, { kind: "command" }>,
    prompt: string,
  ) => {
    const inScope = (tab: TerminalTab) =>
      tab.projectId === target && tab.worktreePath === path;
    const bound = launch.kind === "agent" ? launch : undefined;
    const fresh = bound && entry.fresh_context;
    const expectedAgent =
      bound?.agent === "claude_teams" ? "claude" : bound?.agent;
    const selectConversation = t(
      bound
        ? "terminalToolbar.selectAgentConversation"
        : "terminalToolbar.selectAnyConversation",
    );
    const send = async (
      session: string,
      core: boolean,
      isCurrent: () => boolean,
      agent?: HerdrPane,
    ) => {
      const acceptsFollowUp = (status: string) =>
        status === HERDR_AGENT_DONE || status === HERDR_AGENT_WORKING;
      if (
        !agent?.agent_session ||
        (expectedAgent && agent.agent !== expectedAgent) ||
        (agent.agent_status !== HERDR_AGENT_IDLE &&
          agent.agent_status !== HERDR_AGENT_DONE &&
          (fresh || agent.agent_status !== HERDR_AGENT_WORKING))
      ) {
        onError(t(AGENT_NOT_READY_KEY));
        return;
      }
      const target = herdrTarget(session, agent);
      const unseen =
        (agent.display_status ?? agent.agent_status) === HERDR_AGENT_DONE;
      if (core && (unseen || agent.agent_status === HERDR_AGENT_DONE)) {
        if (unseen) await runHerdrAction(target, HERDR_MARK_SEEN);
        const found = await lookupHerdrPane(target).catch(() => undefined);
        if (!isCurrent()) return;
        const current = found?.pane;
        // Acknowledge the completed turn without sending into a different turn.
        if (
          !found?.core ||
          !current ||
          current.workspace_id !== target.workspace_id ||
          current.revision !== target.revision ||
          current.agent !== agent.agent ||
          herdrDirectoryKey(current.cwd) !== herdrDirectoryKey(agent.cwd) ||
          JSON.stringify(current.agent_session) !==
            JSON.stringify(target.agent_session)
        ) {
          onError(t(AGENT_NOT_READY_KEY));
          return;
        }
        if (
          current.agent_status !== HERDR_AGENT_IDLE &&
          (fresh || !acceptsFollowUp(current.agent_status))
        ) {
          onError(t(AGENT_NOT_READY_KEY));
          return;
        }
      }
      await runHerdrAction(
        target,
        fresh ? "fresh_codex_prompt" : core ? "continue_prompt" : "prompt",
        prompt,
      );
    };
    if (!fresh) {
      if (!activeTab) {
        onError(selectConversation);
        return true;
      }
      const pane = activeTab.activePane;
      const selected = terminalPaneProps(activeTab, pane);
      if (
        selected.projectId !== target ||
        herdrDirectoryKey(selected.worktreePath) !== herdrDirectoryKey(path)
      ) {
        onError(selectConversation);
        return true;
      }
      const control = controls.current.get(pane);
      const identity =
        control?.coreTerminal ?? control?.herdrTarget ?? selected.herdrTarget;
      if (identity) {
        // A closed or replaced pane reads as "not this conversation", as before.
        const found = await lookupHerdrPane(identity).catch(() => undefined);
        const agent = found?.pane;
        const isCurrent = () =>
          selectedTab.current?.id === activeTab.id &&
          selectedTab.current.activePane === pane &&
          controls.current.get(pane) === control;
        if (!isCurrent()) return true;
        if (
          !agent?.agent ||
          (expectedAgent && agent.agent !== expectedAgent) ||
          herdrDirectoryKey(agent.cwd) !== herdrDirectoryKey(path) ||
          (bound?.core_session && !found?.core)
        ) {
          onError(selectConversation);
        } else {
          reveal(activeTab);
          await send(identity.session, !!found?.core, isCurrent, agent);
        }
      } else if (
        !selected.agent ||
        (bound && selected.agent !== bound.agent) ||
        bound?.core_session
      ) {
        onError(selectConversation);
      } else if (!control) {
        onError(t(AGENT_NOT_READY_KEY));
      } else {
        reveal(activeTab);
        await submitTerminalAgentPrompt(control.sessionId, prompt);
      }
      return true;
    }

    const existing = tabs.current.find(
      (tab) =>
        inScope(tab) &&
        tab.quickEntryId === entry.id &&
        tab.agent === bound.agent,
    );
    if (existing) {
      reveal(existing);
      const pane = existing.panes[0];
      const control = controls.current.get(pane);
      const identity = control?.coreTerminal ?? control?.herdrTarget;
      if (!control) onError(t(AGENT_NOT_READY_KEY));
      else if (identity) {
        const found = await lookupHerdrPane(identity).catch(() => undefined);
        if (controls.current.get(pane) === control)
          await send(
            identity.session,
            !!found?.core,
            () => controls.current.get(pane) === control,
            found?.pane,
          );
      } else {
        onError(t("terminalToolbar.freshContextNeedsCore"));
      }
      return true;
    }

    if (!herdrEnabled || !path) return false;
    const session = coreSession ?? bound.core_session ?? DEFAULT_HERDR_SESSION;
    const snapshot = await getHerdrSnapshot(session).catch(() => undefined);
    if (snapshot?.version !== HERDR_CORE_VERSION) return false;
    const matches = snapshot.panes.filter(
      (pane) =>
        pane.desktop_owned &&
        pane.desktop_shortcut_id === entry.id &&
        herdrDirectoryKey(pane.cwd) === herdrDirectoryKey(path),
    );
    if (!matches.length) return false;
    const [match] = matches;
    const restored = tabs.current.find(
      (tab) =>
        inScope(tab) &&
        tab.panes.some((pane) => {
          const attachment = terminalPaneProps(tab, pane).herdrTarget;
          return (
            attachment?.session === session && sameHerdrPane(attachment, match)
          );
        }),
    );
    if (restored) reveal(restored);
    if (matches.length === 1 && restored)
      await send(
        session,
        true,
        () =>
          tabs.current.some((tab) => tab.id === restored.id && inScope(tab)),
        match,
      );
    else onError(t(AGENT_NOT_READY_KEY));
    return true;
  };
  const quickLaunch = async (
    entry: ToolbarEntry,
    launch: ShortcutIntent,
    schemeName?: string,
    source: "toolbar" | "external" = "toolbar",
  ) => {
    const origin = { source, shortcut: entry.id };
    if (entry.project_id && entry.project_id !== target) return;
    const prompt = launch.kind === "command" ? undefined : launch.prompt;
    const goal = launch.kind === "agent" && isCodexGoal(launch.agent, prompt);
    if (entry.dedicated_tab && launch.kind === "agent" && prompt) {
      return runDedicated(entry, launch, prompt, origin);
    }
    if (launching.current) return;
    onError("");
    if (
      prompt &&
      launch.kind !== "command" &&
      (launch.kind === "prompt" || (!goal && !entry.new_tab))
    ) {
      launching.current = true;
      try {
        if (await repeatShortcut(entry, launch, prompt)) return;
      } catch (error) {
        onError(getErrorMessage(error, t("common.error")));
        return;
      } finally {
        launching.current = false;
      }
    }
    if (launch.kind === "prompt") return;
    // Prompt shortcuts start in a directly owned Agent tab.
    const pane = prompt || entry.new_tab ? undefined : activeTarget.current;
    if (pane?.tryQuickLaunch) {
      launching.current = true;
      try {
        if (await pane.tryQuickLaunch(launch, entry.project_id)) return;
        if (activeTarget.current !== pane) return;
      } catch (error) {
        onError(getErrorMessage(error, t("common.error")));
        return;
      } finally {
        launching.current = false;
      }
    }
    if (!canAdd) {
      onError(t("worktree.terminalLimit"));
      return;
    }
    if (launch.kind === "agent" && !launch.prompt) {
      add(
        launch.agent,
        launch.scheme_id,
        schemeName,
        !!launch.core_session,
        origin,
      );
      return;
    }
    const tab = createTerminalTab(target, undefined, path, origin);
    tab.title = entry.label;
    tab.quickLaunch = launch;
    if (launch.kind === "agent") {
      tab.agent = launch.agent;
      if (!goal && !entry.new_tab) tab.quickEntryId = entry.id;
      tab.quickLaunch = {
        ...launch,
        core_session: coreSession ?? launch.core_session,
        ...(tab.quickEntryId && { shortcut_id: tab.quickEntryId }),
        ...(goal && {
          shortcut_id: tab.id,
          tab_title: entry.label.trim() ? entry.label : undefined,
        }),
      };
    }
    open(tab);
  };
  useExternalTerminalShortcut(
    ready,
    path,
    (entry, intent) => quickLaunch(entry, intent, undefined, "external"),
    onError,
  );
  return {
    add,
    handoff,
    quickLaunch,
    hasFocusedPane: () => !!focusedPane(),
  };
}
