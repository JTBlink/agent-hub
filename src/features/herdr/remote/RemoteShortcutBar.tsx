import { useRef } from "react";
import { useTranslation } from "react-i18next";
import {
  TerminalActionBar,
  type TerminalAction,
} from "../../../components/terminal/TerminalActionBar";
import type { PaneControl } from "../../../components/terminal/TerminalPane";
import { copyTerminalText } from "../../../components/terminal/terminalNativeClipboard";
import { useTerminalQuickToolbar } from "../../../components/terminal/useTerminalQuickToolbar";
import { getErrorMessage } from "../../../lib/error";
import type {
  ShortcutIntent,
  ToolbarEntry,
} from "../../../lib/terminalToolbar";
import {
  previewRemoteAgent,
  sendRemote,
  startRemoteInPane,
  type AgentSelection,
  type MachineRef,
  type PaneRef,
  type Placement,
  type RemotePane,
  type RemoteTab,
  type SpawnRequest,
} from "./api";
import { remoteShortcutPlan, type RemoteShortcutPlan } from "./remoteShortcuts";

const REFUSALS = {
  agent: "herdr.remote.selectAgent",
  inspection: "terminalToolbar.dedicatedUnavailable",
} as const;
const REPEAT_INTERVAL_MS = 1000;

/** The terminal shortcut toolbar, delivering to the selected remote terminal. */
export function RemoteShortcutBar({
  session,
  machine,
  pane,
  tabs,
  destination,
  canLaunch,
  canSplit,
  control,
  onSpawn,
  onReveal,
  onShell,
  onStop,
  onError,
}: {
  session: string;
  machine: MachineRef;
  /** The terminal on screen; absent while the workspace has none attached. */
  pane?: PaneRef & Pick<RemotePane, "app" | "cwd">;
  /** The workspace's tabs, where a shortcut finds the terminal it started. */
  tabs: readonly RemoteTab[];
  /** Where a shortcut that starts an Agent places it. */
  destination: Placement;
  canLaunch: boolean;
  canSplit: boolean;
  control: () => PaneControl | null;
  onSpawn: (request: SpawnRequest) => Promise<void>;
  onReveal: (tab: string, address: string) => void;
  onShell: (destination: Placement) => void;
  onStop: (pane: PaneRef) => void;
  onError: (message: string) => void;
}) {
  const { t } = useTranslation();
  const last = useRef({ id: "", at: 0 });
  const running = useRef(new Set<string>());
  const submitted = useRef(new Map<string, number>());
  const report = (error: unknown) =>
    onError(getErrorMessage(error, t("common.error")));
  const start = async (extra: Omit<SpawnRequest, "token" | "destination">) => {
    if (!canLaunch) onError(t("terminalToolbar.unavailable"));
    else await onSpawn({ token: crypto.randomUUID(), destination, ...extra });
  };
  const startAgent = async (selection: AgentSelection, shortcut?: string) => {
    if (!canLaunch) return onError(t("terminalToolbar.unavailable"));
    const preview = await previewRemoteAgent(
      session,
      machine,
      destination,
      selection,
    );
    await start({ agent: { ...preview, selection }, shortcut });
  };
  const deliver = async (plan: RemoteShortcutPlan) => {
    switch (plan.run) {
      case "refuse":
        return onError(t(REFUSALS[plan.needs]));
      case "send":
        if (pane)
          await sendRemote(session, machine, pane, plan.kind, plan.text);
        return;
      case "reveal":
        return onReveal(plan.tab, plan.pane.address);
      case "reuse": {
        const { address, turn = 0 } = plan.pane;
        onReveal(plan.tab, address);
        // Until the Agent reports a newer turn, it has not started the last task.
        const last = submitted.current.get(address);
        if (last !== undefined && turn <= last) return;
        submitted.current.set(address, turn);
        try {
          await sendRemote(session, machine, plan.pane, plan.kind, plan.text);
        } catch (error) {
          submitted.current.delete(address);
          throw error;
        }
        return;
      }
      case "command":
        if (
          plan.newTab ||
          !pane ||
          !(await sendRemote(session, machine, pane, "command", plan.text))
        )
          await start({ command: plan.text, directory: pane?.cwd });
        return;
      case "start":
        if (
          !pane ||
          !(await startRemoteInPane(session, machine, pane, plan.selection))
        )
          await startAgent(plan.selection);
        return;
      case "spawn":
        return startAgent(plan.selection, plan.shortcut);
    }
  };
  const onLaunch = async (entry: ToolbarEntry, launch: ShortcutIntent) => {
    // The Agent reports its new turn late, so a double click would send twice.
    const now = performance.now();
    const repeated =
      last.current.id === entry.id &&
      now - last.current.at < REPEAT_INTERVAL_MS;
    last.current = { id: entry.id, at: now };
    if (repeated || running.current.has(entry.id)) return;
    running.current.add(entry.id);
    onError("");
    try {
      await deliver(remoteShortcutPlan(entry, launch, pane, tabs));
    } catch (error) {
      report(error);
    } finally {
      running.current.delete(entry.id);
    }
  };
  const toolbar = useTerminalQuickToolbar({
    tools: null,
    canAdd: canLaunch,
    onLaunch,
    hasFocusedPane: () => !!control()?.ownsFocus(document.activeElement),
  });
  const run = (action: TerminalAction) => {
    if (!pane) return;
    const { space, tab, address, identity } = pane;
    const ref = { space, tab, address, identity };
    if (action === "close") return onStop(ref);
    if (action === "new_tab") return onShell(destination);
    if (action === "split_right" || action === "split_down")
      return onShell({
        placement: "split",
        anchor: ref,
        direction: action === "split_right" ? "horizontal" : "vertical",
      });
    // Copy and paste act on the attached viewer; a detached terminal has none.
    const viewer = control();
    if (action === "copy" && viewer?.read)
      void copyTerminalText(viewer.read()).catch(report);
    else if (action === "paste") viewer?.paste?.();
  };
  return (
    <>
      {pane ? (
        <TerminalActionBar
          renderToolbar={toolbar.render}
          actions={[
            ...(canLaunch && destination.placement === "tab"
              ? (["new_tab"] as const)
              : []),
            ...(canSplit ? (["split_right", "split_down"] as const) : []),
            "copy",
            "paste",
            "close",
          ]}
          busy={false}
          onAction={run}
        />
      ) : (
        toolbar.render()
      )}
      {toolbar.editor}
    </>
  );
}
