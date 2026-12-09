import { useState } from "react";
import { useTranslation } from "react-i18next";
import { HerdrTerminalTools } from "@app/herdr";
import type {
  HerdrOpenedWorkspace,
  HerdrTarget,
} from "../../integrations/herdr/contracts";
import type { TerminalTab } from "../../lib/terminalLayout";
import type { PaneControl } from "./TerminalPane";
import { LocalTerminalTools } from "./TerminalActionBar";
import { TerminalClipboardDialog } from "./TerminalClipboardDialog";
import { useTerminalQuickToolbar } from "./useTerminalQuickToolbar";

export function TerminalWorkspaceTools({
  active,
  target,
  core,
  inline,
  current,
  onNew,
  onSplit,
  onSidebar,
  sidebarOpen,
  onError,
  onOpen,
  close,
  zoomedPane,
  toggleZoom,
  canSplit,
  toolbar,
}: {
  active?: TerminalTab;
  target?: HerdrTarget;
  core: boolean;
  inline: boolean;
  current: () => PaneControl | null;
  onNew: (tab: TerminalTab) => void;
  onSplit: (direction: TerminalTab["direction"]) => void;
  onSidebar: () => Promise<void>;
  sidebarOpen?: boolean;
  onError: (message: string) => void;
  onOpen: (opened: HerdrOpenedWorkspace) => void;
  close: (tab: TerminalTab, pane: string) => Promise<boolean>;
  zoomedPane: string;
  toggleZoom: (pane: string) => void;
  canSplit: (tab: TerminalTab) => boolean;
  toolbar: Omit<
    Parameters<typeof useTerminalQuickToolbar>[0],
    "onClipboardHistory"
  >;
}) {
  const { t } = useTranslation();
  const [clipboardPane, setClipboardPane] = useState<PaneControl | null>(null);
  const { render: renderToolbar, editor } = useTerminalQuickToolbar({
    ...toolbar,
    onClipboardHistory: () => {
      const pane = current();
      if (pane?.pasteText) setClipboardPane(pane);
    },
  });
  const pasteFromHistory = (paste: (pane: PaneControl) => void) => {
    setClipboardPane(null);
    if (!clipboardPane || current() !== clipboardPane) return;
    const selected = clipboardPane;
    requestAnimationFrame(() => {
      if (current() !== selected) return;
      selected.focus();
      paste(selected);
    });
  };
  return (
    <>
      {target && !core ? (
        <HerdrTerminalTools
          target={target}
          renderToolbar={renderToolbar}
          current={current}
          onError={onError}
          onOpen={onOpen}
        />
      ) : active ? (
        <LocalTerminalTools
          renderToolbar={renderToolbar}
          kind={core ? "core" : inline ? "inline-herdr" : "local"}
          current={current}
          onNew={() => onNew(active)}
          onSplit={onSplit}
          onSidebar={onSidebar}
          sidebarOpen={sidebarOpen}
          onError={onError}
          onClose={() => close(active, active.activePane)}
          closeMessage={
            core && !active.development
              ? t("herdr.stopCoreHelp")
              : active.agent
                ? t("terminalToolbar.stopConfirm")
                : undefined
          }
          zoomed={zoomedPane === active.activePane}
          onZoom={() => toggleZoom(active.activePane)}
          canSplit={canSplit(active)}
          canAdd={false}
          canZoom={active.panes.length > 1}
        />
      ) : (
        renderToolbar()
      )}
      {editor}
      {clipboardPane && (
        <TerminalClipboardDialog
          onClose={() => setClipboardPane(null)}
          onPaste={(text) => pasteFromHistory((pane) => pane.pasteText?.(text))}
          onPasteCurrent={() => pasteFromHistory((pane) => pane.paste?.())}
        />
      )}
    </>
  );
}
