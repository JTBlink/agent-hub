import type { HerdrAgent } from "../../lib/terminalAgents";
import {
  ArrowRightLeft,
  Maximize,
  Minimize,
  PanelBottom,
  PanelRight,
  X,
} from "lucide-react";
import { useTranslation } from "react-i18next";
import type {
  ComponentProps,
  CSSProperties,
  ReactNode,
  Dispatch,
  RefObject,
  SetStateAction,
} from "react";
import { AgentIcon } from "../AgentIcon";
import { TerminalPane, type PaneControl } from "./TerminalPane";
import { useDeferredPaneMount } from "./useDeferredPaneMount";
import type { TerminalTab } from "../../lib/terminalLayout";
import { cn } from "../../utils";
function PaneTitle({
  title,
  modes,
  closable,
  active,
  split,
}: {
  title?: string;
  modes?: ReactNode;
  closable: boolean;
  active: boolean;
  split: boolean;
}) {
  return title || modes ? (
    <div
      className={cn(
        "flex min-w-0 shrink-0 items-center gap-2 border-b pl-2 text-xs font-medium",
        closable ? "pr-8" : "pr-1",
        split && active
          ? "border-accent-border bg-surface-active"
          : "border-border-subtle bg-bg-secondary",
        split && !active ? "text-muted" : "text-primary",
      )}
    >
      <span
        data-terminal-pane-title
        title={title}
        className="min-w-0 flex-1 truncate bg-inherit py-1"
      >
        {title}
      </span>
      {modes}
    </div>
  ) : null;
}

export function TerminalTabPanes({
  chat,
  tab,
  bounds,
  zoomedPane,
  visible,
  controls,
  activeTarget,
  setTabs,
  close,
  split,
  canSplit,
  handoffAgents = [],
  onHandoff,
  toggleZoom,
  paneProps,
  onHerdrActivity,
  onCoreReady,
}: {
  chat?: ReturnType<typeof import("./usePaneChat").usePaneChat>;
  tab: TerminalTab;
  bounds?: Record<string, CSSProperties>;
  zoomedPane: string;
  visible: boolean;
  controls: RefObject<Map<string, PaneControl>>;
  activeTarget: RefObject<PaneControl | null>;
  setTabs: Dispatch<SetStateAction<TerminalTab[]>>;
  close: (tab: TerminalTab, pane: string) => void;
  split: (
    direction: TerminalTab["direction"],
    tab: TerminalTab,
    pane: string,
  ) => void;
  handoffAgents?: readonly { id: HerdrAgent; label: string }[];
  onHandoff?: (tab: TerminalTab, pane: string, agent: HerdrAgent) => void;
  canSplit: (pane: string) => boolean;
  toggleZoom: (pane: string) => void;
  onHerdrActivity: (pane: string, active: boolean) => void;
  onCoreReady?: (pane: string, identity?: PaneControl["coreTerminal"]) => void;
  paneProps: (
    tab: TerminalTab,
    pane: string,
  ) => Pick<
    ComponentProps<typeof TerminalPane>,
    "projectId" | "worktreePath" | "agent" | "herdrTarget"
  >;
}) {
  const { t } = useTranslation();
  // Services, scripts and quick launches start at once; restored viewers and
  // other hidden shells take turns.
  const mounted = useDeferredPaneMount(
    visible ||
      !!tab.development ||
      !!tab.nativeTask ||
      !!tab.scriptPath ||
      !!tab.quickLaunch,
  );
  const zoomed = tab.panes.includes(zoomedPane);
  const showSplitFocus = visible && tab.panes.length > 1 && !zoomed;
  const selectPane = (pane: string) => {
    if (!visible || tab.activePane === pane) return;
    setTabs((previous) =>
      previous.map((item) =>
        item.id === tab.id &&
        item.activePane !== pane &&
        item.panes.includes(pane)
          ? { ...item, activePane: pane }
          : item,
      ),
    );
  };
  return (
    <>
      {" "}
      {tab.panes.map((pane) => {
        const paneVisible = visible && (!zoomed || zoomedPane === pane);
        const active = paneVisible && tab.activePane === pane;
        const mode = active ? chat : undefined;
        const appearance = tab.corePaneAppearance?.[pane];
        const title = appearance
          ? appearance.title
          : tab.paneAttachments?.[pane]?.pane_title;
        return (
          <div
            key={pane}
            data-terminal-pane={pane}
            style={
              zoomedPane === pane
                ? { left: "0%", top: "0%", width: "100%", height: "100%" }
                : bounds?.[pane]
            }
            className={cn(
              "absolute flex flex-col min-h-0 min-w-0 overflow-hidden border",
              zoomed && pane !== zoomedPane && "hidden",
              showSplitFocus && active
                ? "border-accent"
                : "border-border-subtle",
              showSplitFocus &&
                !active &&
                "after:pointer-events-none after:absolute after:inset-0 after:z-[1] after:bg-[color:var(--terminal-background)] after:opacity-[0.15]",
            )}
            onFocusCapture={() => selectPane(pane)}
            onPointerDownCapture={(event) => {
              const target = event.target;
              if (
                event.button === 0 &&
                target instanceof Element &&
                event.currentTarget.contains(target) &&
                !target.closest("button")
              )
                selectPane(pane);
            }}
          >
            <PaneTitle
              modes={mode?.modes}
              closable={tab.panes.length > 1}
              title={title}
              active={active}
              split={showSplitFocus}
            />
            {tab.panes.length > 1 && (
              <button
                type="button"
                className="app-button-ghost absolute right-1 top-1 z-10"
                aria-label={t("terminal.closePane")}
                onClick={() => close(tab, pane)}
              >
                <X size={12} />
              </button>
            )}
            {tab.previewUncertain && !tab.previewPending && (
              <p
                role="alert"
                className="shrink-0 px-2 py-1 text-xs text-danger"
              >
                {t("preview.agentUncertain")}
              </p>
            )}
            <div
              id={mode && mode.id + "-terminal-panel"}
              role={mode && "tabpanel"}
              aria-labelledby={mode && mode.id + "-terminal-tab"}
              hidden={!!mode?.content}
              className={
                mode?.content
                  ? "hidden"
                  : "flex min-h-0 min-w-0 flex-1 flex-col"
              }
            >
              {tab.previewPending ? (
                <div role="status" className="p-3 text-xs text-muted">
                  {t(
                    tab.previewUncertain
                      ? "preview.agentUncertain"
                      : "common.loading",
                  )}
                </div>
              ) : !mounted ? null : (
                <TerminalPane
                  {...paneProps(tab, pane)}
                  paneLaunch={tab.launches?.[pane]}
                  trace={{
                    ...(tab.origins?.[pane] ?? { source: "restore" }),
                    tab: tab.id,
                    pane,
                  }}
                  scriptPath={
                    pane === tab.panes[0] ? tab.scriptPath : undefined
                  }
                  nativeTask={tab.nativeTask}
                  nativeAgent={tab.nativeAgent}
                  agentCoreSession={tab.agentCoreSession}
                  launchSchemeId={tab.launchSchemeId}
                  quickLaunch={
                    pane === tab.panes[0] ? tab.quickLaunch : undefined
                  }
                  development={
                    pane === tab.panes[0] ? tab.development : undefined
                  }
                  appearance={appearance}
                  visible={paneVisible && !mode?.content}
                  active={active && !mode?.content}
                  onHerdrActivity={(active) => onHerdrActivity(pane, active)}
                  paneActions={[
                    {
                      key: "split-right",
                      label: t("terminal.splitRight"),
                      icon: <PanelRight size={14} />,
                      separatorBefore: true,
                      disabled: !canSplit(pane),
                      onSelect: () => split("horizontal", tab, pane),
                    },
                    {
                      key: "split-down",
                      label: t("terminal.splitDown"),
                      icon: <PanelBottom size={14} />,
                      disabled: !canSplit(pane),
                      onSelect: () => split("vertical", tab, pane),
                    },
                    ...(onHandoff && handoffAgents.length
                      ? [
                          {
                            key: "handoff",
                            label: t("terminal.handoff"),
                            icon: <ArrowRightLeft size={14} />,
                            submenu: handoffAgents.map(({ id, label }) => ({
                              key: id,
                              label,
                              icon: (
                                <AgentIcon
                                  agentKey={id}
                                  className="size-full rounded-none border-0 bg-transparent"
                                />
                              ),
                              onSelect: () => onHandoff(tab, pane, id),
                            })),
                          },
                        ]
                      : []),
                    {
                      key: "zoom",
                      label: t(
                        zoomedPane === pane
                          ? "terminal.restore"
                          : "terminal.maximize",
                      ),
                      icon:
                        zoomedPane === pane ? (
                          <Minimize size={14} />
                        ) : (
                          <Maximize size={14} />
                        ),
                      disabled: tab.panes.length < 2,
                      onSelect: () => {
                        selectPane(pane);
                        toggleZoom(pane);
                      },
                    },
                    {
                      key: "close",
                      label: t(
                        tab.development
                          ? "fileTree.hideDevelopmentTerminal"
                          : "terminal.closePane",
                      ),
                      icon: <X size={14} />,
                      separatorBefore: true,
                      onSelect: () => close(tab, pane),
                    },
                  ]}
                  onReady={(control) => {
                    onCoreReady?.(pane, control?.coreTerminal);
                    if (control) {
                      controls.current.set(pane, control);
                      if (active && !mode?.content)
                        activeTarget.current = control;
                    } else {
                      const previous = controls.current.get(pane);
                      controls.current.delete(pane);
                      if (activeTarget.current === previous)
                        activeTarget.current = null;
                    }
                  }}
                />
              )}
            </div>
            {mode && (
              <div
                id={mode.id + "-chat-panel"}
                role="tabpanel"
                aria-labelledby={mode.id + "-chat-tab"}
                hidden={!mode.content}
                className={
                  mode.content ? "flex min-h-0 min-w-0 flex-1" : "hidden"
                }
              >
                {mode.content}
              </div>
            )}
          </div>
        );
      })}
    </>
  );
}
