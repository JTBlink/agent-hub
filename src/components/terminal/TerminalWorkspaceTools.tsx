import { useTranslation } from "react-i18next";
import { HerdrTerminalTools } from "@app/herdr";
import type {
  HerdrOpenedWorkspace,
  HerdrTarget,
} from "../../integrations/herdr/contracts";
import type { TerminalTab } from "../../lib/terminalLayout";
import type { PaneControl } from "./TerminalPane";
import { LocalTerminalTools } from "./TerminalActionBar";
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
  toolbar: Parameters<typeof useTerminalQuickToolbar>[0];
}) {
  const { t } = useTranslation();
  const { render: renderToolbar, editor } = useTerminalQuickToolbar(toolbar);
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
          stopLabel={t("terminalToolbar.stop")}
          stopMessage={t("terminalToolbar.stopConfirm")}
          onStop={
            !core && active.agent
              ? (control) =>
                  current() === control
                    ? close(active, active.activePane)
                    : Promise.resolve(false)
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
    </>
  );
}
