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
  runHerdrAction,
} from "@app/herdr";
import { herdrTarget, sameHerdrPane } from "../../integrations/herdr/contracts";
import { getErrorMessage } from "../../lib/error";
import type { HerdrAgent } from "../../lib/terminalAgents";
import {
  submitTerminalAgentPrompt,
  type TerminalQuickLaunch,
} from "../../lib/terminalApi";
import type { ToolbarEntry } from "../../lib/terminalToolbar";
import { createTerminalTab, type TerminalTab } from "../../lib/terminalLayout";
import type { PaneControl } from "./TerminalPane";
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
      const existing = tabs.current.find(
        (tab) =>
          tab.quickEntryId === entry.id &&
          tab.projectId === target &&
          tab.worktreePath === path &&
          tab.agent === launch.agent,
      );
      if (existing) {
        reveal(existing);
        const paneId = existing.panes[0];
        const control = controls.current.get(paneId);
        if (!control) {
          onError(t("terminalToolbar.agentNotReady"));
          return;
        }
        launching.current = true;
        try {
          const identity = control.coreTerminal ?? control.herdrTarget;
          if (identity) {
            const snapshot = await getHerdrSnapshot(identity.session);
            const agent = snapshot.agents.find((item) =>
              sameHerdrPane(identity, item),
            );
            if (
              !agent?.agent_session ||
              !["idle", "done"].includes(agent.agent_status) ||
              controls.current.get(paneId) !== control
            ) {
              onError(t("terminalToolbar.agentNotReady"));
              return;
            }
            await runHerdrAction(
              herdrTarget(identity.session, agent),
              entry.fresh_context ? "fresh_codex_prompt" : "prompt",
              prompt,
            );
          } else if (entry.fresh_context) {
            onError(t("terminalToolbar.freshContextNeedsCore"));
          } else {
            await submitTerminalAgentPrompt(control.sessionId, prompt);
          }
        } catch (error) {
          onError(getErrorMessage(error, t("common.error")));
        } finally {
          launching.current = false;
        }
        return;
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
      tab.quickEntryId = entry.id;
      tab.quickLaunch = {
        ...launch,
        core_session: coreSession ?? launch.core_session,
      };
    }
    open(tab);
  };
  useExternalTerminalShortcut(ready, path, quickLaunch, onError);
  return { add, quickLaunch, hasFocusedPane: () => !!focusedPane() };
}
