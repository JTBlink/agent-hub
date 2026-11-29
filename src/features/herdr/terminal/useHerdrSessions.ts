import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type Dispatch,
  type SetStateAction,
  type RefObject,
} from "react";
import { useTranslation } from "react-i18next";
import * as api from "../api";
import { DEFAULT_HERDR_SESSION } from "../lib/herdrControlApi";
import { getErrorMessage } from "../../../lib/error";
import {
  TERMINAL_PANE_LIMIT,
  terminalHerdrSession,
  type TerminalTab,
} from "../../../lib/terminalLayout";
import type { PaneControl } from "../../../components/terminal/TerminalPane";
import { attachHerdrWorkspaceTabs, findHerdrClient } from "./herdrClientTabs";
import { herdrWorkspaceAttachment } from "../lib/herdrWorkspaceTabs";
import { isHerdrCoreTarget } from "../../../integrations/herdr/contracts";

/** Toolbar entry shares the same session client registry as menu and sidebar attachments. */
export function useHerdrSessions(
  visible: boolean,
  tab: TerminalTab | undefined,
  current: () => PaneControl | null,
  setTabs: Dispatch<SetStateAction<TerminalTab[]>>,
  tabs: RefObject<TerminalTab[]>,
  selectTab: (id: string) => void,
) {
  const { t } = useTranslation();
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const latest = useRef({ visible, tab, current });
  useLayoutEffect(() => {
    latest.current = { visible, tab, current };
  });
  const selection = useRef(0);
  useLayoutEffect(() => {
    selection.current += 1;
  }, [visible, tab?.activePane]);
  const pending = useRef(false);
  const mounted = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const openDefault = async (fallback: () => Promise<void>) => {
    const session = DEFAULT_HERDR_SESSION;
    if (pending.current) return;
    const scope = latest.current;
    const pane = scope.current();
    if (!scope.visible || !scope.tab || !pane) return;
    const activeTab = scope.tab;
    const selectionRevision = selection.current;
    const input = pane.inputRevision();
    const valid = () =>
      mounted.current &&
      selection.current === selectionRevision &&
      latest.current.visible &&
      latest.current.tab?.activePane === activeTab.activePane &&
      latest.current.current() === pane &&
      pane.inputRevision() === input;
    pending.current = true;
    setBusy(true);
    setNotice("");
    try {
      const preferred =
        pane.coreTerminal ||
        terminalHerdrSession(activeTab, activeTab.activePane)
          ? undefined
          : { tab: activeTab, pane: activeTab.activePane };
      if (
        !pane.coreTerminal &&
        !preferred &&
        !findHerdrClient(tabs.current, session) &&
        tabs.current.reduce((count, tab) => count + tab.panes.length, 0) >=
          TERMINAL_PANE_LIMIT
      )
        throw new Error(t("worktree.terminalLimit"));
      const initial =
        pane.coreTerminal ||
        pane.herdrTarget ||
        findHerdrClient(tabs.current, session)
          ? null
          : await api.terminalLaunchState(pane.sessionId);
      if (initial && !initial.ready && !initial.herdr_active)
        throw new Error(t("terminal.herdrBusy"));
      const inventory = await api.getHerdrInventory();
      if (!valid()) return;
      if (!(inventory.core_installed ?? inventory.installed)) {
        if (inventory.core) throw new Error(t("herdr.coreMissing"));
        const existing = findHerdrClient(tabs.current, session);
        if (existing) {
          selectTab(existing.tab.id);
          return;
        }
        if (!preferred) throw new Error(t("terminal.herdrBusy"));
        await fallback();
        if (valid())
          setTabs((tabs) =>
            tabs.map((item) =>
              item.id === activeTab.id
                ? { ...item, herdrSession: session }
                : item,
            ),
          );
        return;
      }
      await api.prepareHerdrSession();
      if (!valid()) return;
      const ensured = await api.ensureHerdrWorkspace(
        session,
        activeTab.projectId,
        activeTab.worktreePath,
      );
      const snapshot = isHerdrCoreTarget(ensured.target)
        ? await api.getHerdrSnapshot(session).catch(() => null)
        : null;
      if (!valid()) return;
      const { workspaceTabs, ...opened } = herdrWorkspaceAttachment(
        snapshot,
        ensured,
      );
      const owner = (values: TerminalTab[], item: api.HerdrOpenedWorkspace) => {
        const tab = values.find((value) => value.id === activeTab.id);
        const target = item.target;
        return tab?.panes.includes(activeTab.activePane) &&
          pane.coreTerminal?.session === target.session &&
          pane.coreTerminal.pane_id === target.pane_id &&
          pane.coreTerminal.terminal_id === target.terminal_id
          ? { tab, pane: activeTab.activePane }
          : undefined;
      };
      if (
        !preferred &&
        !owner(tabs.current, opened) &&
        !findHerdrClient(tabs.current, session, opened.target) &&
        tabs.current.reduce((count, tab) => count + tab.panes.length, 0) >=
          TERMINAL_PANE_LIMIT
      )
        throw new Error(t("worktree.terminalLimit"));
      if (initial) {
        const state = await api.terminalLaunchState(pane.sessionId);
        if (!valid()) return;
        if (
          state.revision !== initial.revision ||
          (!state.ready && !state.herdr_active)
        )
          throw new Error(t("terminal.herdrBusy"));
      }
      const reserved = new Map();
      const apply = (values: TerminalTab[]) =>
        attachHerdrWorkspaceTabs(
          values,
          opened,
          workspaceTabs,
          owner,
          preferred,
          reserved,
        );
      const { tabId } = apply(tabs.current);
      if (!tabId) throw new Error(t("worktree.terminalLimit"));
      setTabs((previous) => apply(previous).tabs);
      selectTab(tabId);
      if (
        pane.herdrTarget?.session === session &&
        pane.herdrTarget.workspace_id === opened.target.workspace_id
      )
        pane.focus();
    } catch (error) {
      if (valid()) setNotice(getErrorMessage(error, t("common.error")));
    } finally {
      pending.current = false;
      if (mounted.current) setBusy(false);
    }
  };
  const paneProps = (tab: TerminalTab, pane: string) => {
    const attachment = tab.paneAttachments?.[pane];
    return {
      projectId: attachment?.project_id ?? tab.projectId,
      worktreePath: attachment?.path ?? tab.worktreePath,
      agent: attachment ? undefined : tab.agent,
      herdrTarget: attachment?.target ?? tab.herdrTarget,
    };
  };
  return {
    busy,
    notice,
    openDefault,
    paneProps,
    target: tab?.paneAttachments?.[tab.activePane]?.target,
  };
}
