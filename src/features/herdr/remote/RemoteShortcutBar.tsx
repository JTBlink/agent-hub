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
  type MachineRef,
  type PaneRef,
  type Placement,
  type RemotePane,
  type SpawnRequest,
} from "./api";
import { remoteShortcutPlan } from "./remoteShortcuts";

const REFUSALS = {
  agent: "herdr.remote.selectAgent",
  shell: "herdr.remote.selectShell",
  local: "herdr.remote.localShortcut",
} as const;

/** The terminal shortcut toolbar, delivering to the selected remote terminal. */
export function RemoteShortcutBar({
  session,
  machine,
  pane,
  destination,
  canLaunch,
  canSplit,
  control,
  onSpawn,
  onShell,
  onStop,
  onError,
}: {
  session: string;
  machine: MachineRef;
  /** The terminal on screen; absent while the workspace has none attached. */
  pane?: PaneRef & Pick<RemotePane, "app">;
  /** Where a shortcut that starts an Agent places it. */
  destination: Placement;
  canLaunch: boolean;
  canSplit: boolean;
  control: () => PaneControl | null;
  onSpawn: (request: SpawnRequest) => Promise<void>;
  onShell: (destination: Placement) => void;
  onStop: (pane: PaneRef) => void;
  onError: (message: string) => void;
}) {
  const { t } = useTranslation();
  const report = (error: unknown) =>
    onError(getErrorMessage(error, t("common.error")));
  const onLaunch = async (entry: ToolbarEntry, launch: ShortcutIntent) => {
    const plan = remoteShortcutPlan(entry, launch, pane);
    onError("");
    try {
      if (plan.run === "refuse") {
        onError(t(REFUSALS[plan.needs]));
      } else if (plan.run === "send") {
        if (pane)
          await sendRemote(session, machine, pane, plan.kind, plan.text);
      } else {
        if (!canLaunch) {
          onError(t("terminalToolbar.unavailable"));
          return;
        }
        const preview = await previewRemoteAgent(
          session,
          machine,
          destination,
          plan.selection,
        );
        await onSpawn({
          token: crypto.randomUUID(),
          destination,
          agent: { ...preview, selection: plan.selection },
        });
      }
    } catch (error) {
      report(error);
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
