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
  HERDR_AGENT_DONE,
  HERDR_AGENT_IDLE,
  HERDR_CORE_VERSION,
  HERDR_MARK_SEEN,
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

const AGENT_NOT_READY_KEY = "terminalToolbar.agentNotReady";
const AGENT_FINISHED_KEY = "terminalToolbar.agentFinished";
const CORE_DONE_SEND_ERROR = /^\S+ is done, not idle$/;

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
    const send = async (
      session: string,
      core: boolean,
      isCurrent: () => boolean,
      agent?: HerdrPane,
    ) => {
      if (
        !agent?.agent_session ||
        agent.agent !== expectedAgent ||
        (agent.agent_status !== HERDR_AGENT_IDLE &&
          agent.agent_status !== HERDR_AGENT_DONE)
      ) {
        onError(t(AGENT_NOT_READY_KEY));
        return;
      }
      const target = herdrTarget(session, agent);
      const unseen =
        (agent.display_status ?? agent.agent_status) === HERDR_AGENT_DONE;
      if (core && (unseen || agent.agent_status === HERDR_AGENT_DONE)) {
        if (unseen) await runHerdrAction(target, HERDR_MARK_SEEN);
        const snapshot = await getHerdrSnapshot(session);
        if (!isCurrent()) return;
        const current = snapshot.agents.find((pane) =>
          sameHerdrPane(target, pane),
        );
        // Acknowledge the completed turn without sending into a different turn.
        if (
          snapshot.version !== HERDR_CORE_VERSION ||
          !current ||
          current.workspace_id !== target.workspace_id ||
          current.revision !== target.revision ||
          current.agent !== expectedAgent ||
          herdrDirectoryKey(current.cwd) !== herdrDirectoryKey(agent.cwd) ||
          JSON.stringify(current.agent_session) !==
            JSON.stringify(target.agent_session)
        ) {
          onError(t(AGENT_NOT_READY_KEY));
          return;
        }
        if (current.agent_status !== HERDR_AGENT_IDLE) {
          onError(
            t(
              current.agent_status === HERDR_AGENT_DONE
                ? AGENT_FINISHED_KEY
                : AGENT_NOT_READY_KEY,
            ),
          );
          return;
        }
      }
      try {
        await runHerdrAction(
          target,
          entry.fresh_context ? "fresh_codex_prompt" : "prompt",
          prompt,
        );
      } catch (error) {
        // Core can mark the turn done between the snapshot and the guarded send.
        if (core && CORE_DONE_SEND_ERROR.test(getErrorMessage(error, "")))
          onError(t(AGENT_FINISHED_KEY));
        else throw error;
      }
    };
    if (existing) {
      reveal(existing);
      const pane = existing.panes[0];
      const control = controls.current.get(pane);
      const identity = control?.coreTerminal ?? control?.herdrTarget;
      if (!control) onError(t(AGENT_NOT_READY_KEY));
      else if (identity) {
        const snapshot = await getHerdrSnapshot(identity.session);
        if (controls.current.get(pane) === control)
          await send(
            identity.session,
            snapshot.version === HERDR_CORE_VERSION,
            () => controls.current.get(pane) === control,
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
