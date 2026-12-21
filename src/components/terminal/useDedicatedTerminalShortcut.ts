import { useLayoutEffect, useRef, type RefObject } from "react";
import { useTranslation } from "react-i18next";
import {
  DEFAULT_HERDR_SESSION,
  getHerdrSnapshot,
  herdrEnabled,
  openHerdrWorkspace,
  runHerdrAction,
} from "@app/herdr";
import {
  HERDR_AGENT_DONE,
  HERDR_AGENT_IDLE,
  HERDR_CORE_VERSION,
  herdrDirectoryKey,
  herdrRefusedStartupSend,
  herdrTarget,
  sameHerdrPane,
  type HerdrOpenedWorkspace,
  type HerdrPane,
  type HerdrTarget,
} from "../../integrations/herdr/contracts";
import { getErrorMessage } from "../../lib/error";
import type { TerminalQuickLaunch } from "../../lib/terminalApi";
import { createTerminalTab, type TerminalTab } from "../../lib/terminalLayout";
import { isCodexGoal, type ToolbarEntry } from "../../lib/terminalToolbar";
import type { PaneControl } from "./TerminalPane";
import { terminalPaneProps } from "./terminalPaneProps";

const REPEAT_INTERVAL_MS = 1000;
const START_TIMEOUT_MS = 60_000;
const MAX_STARTUP_RETRIES = 2;

type AgentLaunch = Extract<TerminalQuickLaunch, { kind: "agent" }>;
type ShortcutRun = {
  pending: boolean;
  lastClick: number;
  submitted?: HerdrTarget;
};

function ready(pane?: HerdrPane) {
  return (
    !!pane?.agent_session &&
    (pane.agent_status === HERDR_AGENT_IDLE ||
      pane.agent_status === HERDR_AGENT_DONE)
  );
}

async function submitDedicated(
  run: ShortcutRun,
  target: HerdrTarget,
  prompt: string,
  freshGoal: boolean,
  nextPane: () => Promise<HerdrPane | undefined>,
  expectedAgent: string,
) {
  for (let retry = 0; ; retry++) {
    run.submitted = target;
    try {
      await runHerdrAction(
        target,
        freshGoal ? "fresh_codex_prompt" : "dedicated_prompt",
        prompt,
      );
      return;
    } catch (error) {
      // A fresh goal can already have sent /clear. Never replay that sequence.
      if (freshGoal || !herdrRefusedStartupSend(error, target)) throw error;
      run.submitted = undefined;
      if (retry >= MAX_STARTUP_RETRIES || target.revision !== 0) throw error;
      const latest = await nextPane();
      // Resubmit the original target so Core also verifies its agent session.
      if (
        !latest?.agent_session ||
        latest.agent !== expectedAgent ||
        latest.agent_status !== HERDR_AGENT_IDLE ||
        latest.workspace_id !== target.workspace_id ||
        latest.revision !== target.revision ||
        !sameHerdrPane(latest, target)
      )
        throw error;
    }
  }
}

/** Reuse one agent tab per shortcut and checkout and ignore repeat submissions. */
export function useDedicatedTerminalShortcut({
  projectId,
  path,
  tabs,
  controls,
  open,
  reveal,
  attach,
  canAdd,
  onError,
}: {
  projectId: string;
  path?: string;
  tabs: RefObject<TerminalTab[]>;
  controls: RefObject<Map<string, PaneControl>>;
  open: (tab: TerminalTab) => void;
  reveal: (tab: TerminalTab) => void;
  attach: (workspace: HerdrOpenedWorkspace) => void;
  canAdd: () => boolean;
  onError: (message: string) => void;
}) {
  const { t } = useTranslation();
  const runs = useRef(new Map<string, ShortcutRun>());
  const scope = useRef(Symbol());
  useLayoutEffect(() => {
    scope.current = Symbol();
    return () => {
      scope.current = Symbol();
    };
  }, [projectId, path]);

  return async (
    entry: ToolbarEntry,
    launch: AgentLaunch,
    prompt: string,
    origin: import("../../lib/terminalLayout").TerminalOrigin,
  ) => {
    const unavailable = () =>
      new Error(t("terminalToolbar.dedicatedUnavailable"));
    if (!herdrEnabled || !path) {
      onError(unavailable().message);
      return;
    }
    const key = JSON.stringify([projectId, path, entry.id]);
    const now = performance.now();
    const run = runs.current.get(key) ?? {
      pending: false,
      lastClick: -Infinity,
    };
    const tooSoon = now - run.lastClick < REPEAT_INTERVAL_MS;
    run.lastClick = now;
    if (run.pending || tooSoon) return;
    run.pending = true;
    runs.current.set(key, run);

    const workspace = scope.current;
    const current = () => scope.current === workspace;
    const session = launch.core_session ?? DEFAULT_HERDR_SESSION;
    const expectedAgent =
      launch.agent === "claude_teams" ? "claude" : launch.agent;
    const checkout = herdrDirectoryKey(path);
    const inCheckout = (tab: TerminalTab) =>
      tab.projectId === projectId &&
      herdrDirectoryKey(tab.worktreePath) === checkout;
    const read = async () => {
      const snapshot = await getHerdrSnapshot(session);
      if (!current()) return;
      if (snapshot.version !== HERDR_CORE_VERSION) throw unavailable();
      const matches = snapshot.panes.filter(
        (pane) =>
          pane.desktop_owned &&
          pane.desktop_shortcut_id === entry.id &&
          herdrDirectoryKey(pane.cwd) === checkout,
      );
      if (matches.length > 1) throw unavailable();
      return matches[0];
    };

    onError("");
    try {
      let pane = await read();
      let createdTabId: string | undefined;
      const stillOpen = () =>
        current() &&
        (!createdTabId || tabs.current.some(({ id }) => id === createdTabId));
      const nextPane = async () => {
        await new Promise((resolve) => setTimeout(resolve, REPEAT_INTERVAL_MS));
        if (!stillOpen()) return;
        const latest = await read();
        return stillOpen() ? latest : undefined;
      };
      if (!current()) return;
      const freshGoal = !!pane && isCodexGoal(launch.agent, prompt);
      if (pane) {
        const attached = pane;
        const tab = tabs.current.find(
          (tab) =>
            inCheckout(tab) &&
            tab.panes.some((id) => {
              const target =
                controls.current.get(id)?.coreTerminal ??
                terminalPaneProps(tab, id).herdrTarget;
              return (
                target?.session === session && sameHerdrPane(target, attached)
              );
            }),
        );
        if (tab) reveal(tab);
        else {
          const opened = await openHerdrWorkspace(
            session,
            pane.workspace_id,
            pane.pane_id,
          );
          if (!current()) return;
          attach(opened);
        }
      } else {
        const starting = tabs.current.find(
          (tab) =>
            inCheckout(tab) &&
            tab.quickLaunch?.kind === "agent" &&
            tab.quickLaunch.shortcut_id === entry.id &&
            tab.quickLaunch.core_session === session &&
            !tab.quickLaunch.prompt,
        );
        if (starting) {
          reveal(starting);
          return;
        }
        if (!canAdd()) throw new Error(t("worktree.terminalLimit"));
        const tab = createTerminalTab(projectId, undefined, path, origin);
        tab.title = entry.label;
        tab.agent = launch.agent;
        tab.quickLaunch = {
          ...launch,
          core_session: session,
          shortcut_id: entry.id,
          tab_title: entry.label,
          prompt: undefined,
        };
        createdTabId = tab.id;
        open(tab);
        const deadline = performance.now() + START_TIMEOUT_MS;
        while (!ready(pane)) {
          if (pane?.attention_kind === "error" || performance.now() >= deadline)
            throw unavailable();
          pane = await nextPane();
          if (!stillOpen()) return;
        }
      }

      if (!current() || !pane || !ready(pane)) return;
      if (pane.agent !== expectedAgent) throw unavailable();
      if (
        run.submitted &&
        sameHerdrPane(run.submitted, pane) &&
        pane.revision <= run.submitted.revision
      )
        return;
      await submitDedicated(
        run,
        herdrTarget(session, pane),
        prompt,
        freshGoal,
        nextPane,
        expectedAgent,
      );
    } catch (error) {
      if (current()) onError(getErrorMessage(error, unavailable().message));
    } finally {
      run.pending = false;
    }
  };
}
