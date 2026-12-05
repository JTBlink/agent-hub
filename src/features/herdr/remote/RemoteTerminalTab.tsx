import { useCallback, useMemo, useState, type ComponentProps } from "react";
import { Link2Off, PanelBottom, PanelRight, Square } from "lucide-react";
import { useTranslation } from "react-i18next";
import { TerminalPane } from "../../../components/terminal/TerminalPane";
import { terminalPaneBounds } from "../../../lib/terminalPaneLayout";
import { cn } from "../../../utils";
import {
  remoteViewer,
  type PaneRef,
  type Placement,
  type RemotePane,
  type RemoteSpace,
  type RemoteTab,
} from "./api";
import { standaloneSpace, type RemoteLocation } from "./navigation";

export function RemoteTerminalTab({
  target,
  space,
  tab,
  activePane,
  onSelect,
  onSplit,
  onStop,
  disabled,
}: {
  target: RemoteLocation;
  space: RemoteSpace;
  tab: RemoteTab;
  activePane?: string;
  onSelect: (address: string) => void;
  onSplit: (placement: Placement) => void;
  onStop: (pane: PaneRef) => void;
  disabled: boolean;
}) {
  const ids = tab.panes.map((pane) => `hc:${pane.address}`);
  const bounds = terminalPaneBounds({
    panes: ids,
    activePane: `hc:${activePane ?? tab.panes[0]?.address}`,
    direction: "horizontal",
    layout: tab.layout ?? undefined,
  });
  return (
    <div className="relative min-h-0 grow" role="tabpanel">
      {tab.panes.map((pane) => (
        <RemotePaneView
          key={JSON.stringify([pane.address, pane.identity])}
          target={target}
          space={space.id}
          tab={tab.id}
          pane={pane}
          splitAllowed={!disabled}
          active={
            activePane
              ? activePane === pane.address
              : tab.panes[0]?.address === pane.address
          }
          bounds={bounds[`hc:${pane.address}`]}
          onSelect={() => onSelect(pane.address)}
          onSplit={onSplit}
          onStop={onStop}
        />
      ))}
    </div>
  );
}

function RemotePaneView({
  target,
  space,
  tab,
  pane,
  active,
  bounds,
  splitAllowed,
  onSelect,
  onSplit,
  onStop,
}: {
  target: RemoteLocation;
  space: string;
  tab: string;
  pane: RemotePane;
  active: boolean;
  bounds: React.CSSProperties | undefined;
  splitAllowed: boolean;
  onSelect: () => void;
  onSplit: (placement: Placement) => void;
  onStop: (pane: PaneRef) => void;
}) {
  const { t } = useTranslation();
  const [detached, setDetached] = useState(false);
  const [exited, setExited] = useState(false);
  const {
    session,
    machine: { id, name, session: remoteSession },
  } = target;
  const { address, identity } = pane;
  const ref = useMemo(
    () => ({ space, tab, address, identity }),
    [space, tab, address, identity],
  );
  const createSession = useCallback<
    NonNullable<ComponentProps<typeof TerminalPane>["createSession"]>
  >(
    (size, onEvent) =>
      remoteViewer(
        session,
        { id, name, session: remoteSession },
        ref,
        size,
        onEvent,
      ),
    [session, id, name, remoteSession, ref],
  );
  return (
    <section
      style={bounds}
      onFocusCapture={onSelect}
      onPointerDownCapture={(event) => {
        if (!(
          event.target instanceof Element && event.target.closest("button")
        ))
          onSelect();
      }}
      className={cn(
        "absolute flex min-h-0 min-w-0 flex-col overflow-hidden border",
        active ? "border-accent-border" : "border-border-subtle",
      )}
      aria-label={pane.name}
    >
      <header
        className={cn(
          "flex h-7 shrink-0 items-center gap-1 border-b border-border-subtle px-1.5 text-xs",
          active ? "bg-surface-active" : "bg-bg-secondary",
        )}
      >
        <span className="min-w-0 flex-1 truncate" title={pane.cwd || pane.name}>
          {pane.name}
        </span>
        {space !== standaloneSpace && (
          <>
            <button
              type="button"
              className="app-button-ghost p-1"
              disabled={!splitAllowed}
              aria-label={t("terminal.splitRight")}
              onClick={() =>
                onSplit({
                  placement: "split",
                  anchor: ref,
                  direction: "horizontal",
                })
              }
            >
              <PanelRight size={13} />
            </button>
            <button
              type="button"
              className="app-button-ghost p-1"
              disabled={!splitAllowed}
              aria-label={t("terminal.splitDown")}
              onClick={() =>
                onSplit({
                  placement: "split",
                  anchor: ref,
                  direction: "vertical",
                })
              }
            >
              <PanelBottom size={13} />
            </button>
          </>
        )}
        <button
          type="button"
          className="app-button-ghost p-1"
          disabled={detached || exited}
          aria-label={t("herdr.remote.detach")}
          onClick={() => setDetached(true)}
        >
          <Link2Off size={13} />
        </button>
        <button
          type="button"
          className="app-button-ghost p-1 text-danger"
          aria-label={t("herdr.remote.stopTerminal")}
          onClick={() => onStop(ref)}
        >
          <Square size={13} />
        </button>
      </header>
      {detached || exited ? (
        <button
          type="button"
          className="app-button-ghost m-auto px-3 py-2 text-xs"
          onClick={() => {
            setDetached(false);
            setExited(false);
          }}
        >
          {t("herdr.remote.attach")}
        </button>
      ) : (
        <TerminalPane
          projectId=""
          createSession={createSession}
          active={active}
          onReady={() => {}}
          onExit={() => setExited(true)}
        />
      )}
    </section>
  );
}
