import {
  useRef,
  type Dispatch,
  type RefObject,
  type SetStateAction,
} from "react";
import { useTranslation } from "react-i18next";
import {
  DEFAULT_HERDR_SESSION,
  getHerdrSnapshot,
  herdrEnabled,
  runHerdrAction,
} from "@app/herdr";
import {
  herdrTarget,
  herdrDirectoryKey,
  sameHerdrPane,
  type HerdrPane,
} from "../../integrations/herdr/contracts";
import { getErrorMessage } from "../../lib/error";
import type { HerdrAgent } from "../../lib/terminalAgents";
import {
  submitTerminalAgentPrompt,
  type TerminalQuickLaunch,
} from "../../lib/terminalApi";
import type { ToolbarEntry } from "../../lib/terminalToolbar";
import { createTerminalTab, type TerminalTab } from "../../lib/terminalLayout";
import type { PaneControl } from "./TerminalPane";
import { terminalPaneProps } from "./terminalPaneProps";
import { useExternalTerminalShortcut } from "./useExternalTerminalShortcut";

export function useTerminalTabCreation({
  target,
  path,
  coreSession,
  canAdd,
  ready,
  activeTarget,
  tabs,
  controls,
  initialized,
  onSelectTerminal,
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
  tabs: RefObject<TerminalTab[]>;
  controls: RefObject<Map<string, PaneControl>>;
  initialized: RefObject<boolean>;
  onSelectTerminal?: () => void;
  setTabs: Dispatch<SetStateAction<TerminalTab[]>>;
  setActiveId: (id: string) => void;
  onError: (message: string) => void;
}) {
  const { t } = useTranslation();
  const launching = useRef(false);
  const focusedPane = () => {
    const control = activeTarget.current;
    return control?.ownsFocus(document.activeElement) ? control : undefined;
  };
  const reveal = (tab: TerminalTab) => {
    onSelectTerminal?.();
    setActiveId(tab.id);
  };
  const open = (tab: TerminalTab) => {
    initialized.current = true;
    setTabs((previous) => [...previous, tab]);
    reveal(tab);
  };
  const add = (
    agent?: HerdrAgent,
    schemeId?: string,
    schemeName?: string,
    requireCore = false,
  ) => {
    if (!canAdd) return;
    const tab = createTerminalTab(target, undefined, path);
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
    launch: Extract<TerminalQuickLaunch, { kind: "agent" }>,
    prompt: string,
  ) => {
    const inScope = (tab: TerminalTab) =>
      tab.projectId === target && tab.worktreePath === path;
    const existing = tabs.current.find(
      (tab) =>
        inScope(tab) &&
        tab.quickEntryId === entry.id &&
        tab.agent === launch.agent,
    );
    const expectedAgent =
      launch.agent === "claude_teams" ? "claude" : launch.agent;
    const send = async (session: string, core: boolean, agent?: HerdrPane) => {
      if (
        !agent?.agent_session ||
        agent.agent !== expectedAgent ||
        !["idle", "done"].includes(agent.agent_status)
      ) {
        onError(t("terminalToolbar.agentNotReady"));
        return;
      }
      if (core && agent.agent_status === "done") {
        onError(t("terminalToolbar.agentFinished"));
        return;
      }
      try {
        await runHerdrAction(
          herdrTarget(session, agent),
          entry.fresh_context ? "fresh_codex_prompt" : "prompt",
          prompt,
        );
      } catch (error) {
        // Core can mark the turn done between the snapshot and the guarded send.
        if (core && /^\S+ is done, not idle$/.test(getErrorMessage(error, "")))
          onError(t("terminalToolbar.agentFinished"));
        else throw error;
      }
    };
    if (existing) {
      reveal(existing);
      const pane = existing.panes[0];
      const control = controls.current.get(pane);
      const identity = control?.coreTerminal ?? control?.herdrTarget;
      if (!control) onError(t("terminalToolbar.agentNotReady"));
      else if (identity) {
        const snapshot = await getHerdrSnapshot(identity.session);
        if (controls.current.get(pane) === control)
          await send(
            identity.session,
            snapshot.version === "herdr-core",
            snapshot.agents.find((item) => sameHerdrPane(identity, item)),
          );
      } else if (entry.fresh_context) {
        onError(t("terminalToolbar.freshContextNeedsCore"));
      } else {
        await submitTerminalAgentPrompt(control.sessionId, prompt);
      }
      return true;
    }

    if (!herdrEnabled || !path) return false;
    const session = coreSession ?? launch.core_session ?? DEFAULT_HERDR_SESSION;
    const snapshot = await getHerdrSnapshot(session).catch(() => undefined);
    if (snapshot?.version !== "herdr-core") return false;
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
    if (matches.length === 1 && restored) await send(session, true, match);
    else onError(t("terminalToolbar.agentNotReady"));
    return true;
  };
  const quickLaunch = async (
    entry: ToolbarEntry,
    launch: TerminalQuickLaunch,
    schemeName?: string,
  ) => {
    if (launching.current) return;
    if (entry.project_id && entry.project_id !== target) return;
    onError("");
    const prompt = launch.kind === "agent" ? launch.prompt : undefined;
    if (!entry.new_tab && prompt && launch.kind === "agent") {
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
      add(launch.agent, launch.scheme_id, schemeName, !!launch.core_session);
      return;
    }
    const tab = createTerminalTab(target, undefined, path);
    tab.title = entry.label;
    tab.quickLaunch = launch;
    if (launch.kind === "agent") {
      tab.agent = launch.agent;
      if (!entry.new_tab) tab.quickEntryId = entry.id;
      tab.quickLaunch = {
        ...launch,
        core_session: coreSession ?? launch.core_session,
        ...(tab.quickEntryId && { shortcut_id: tab.quickEntryId }),
      };
    }
    open(tab);
  };
  useExternalTerminalShortcut(ready, path, quickLaunch, onError);
  return { add, quickLaunch, hasFocusedPane: () => !!focusedPane() };
}
