import { useCallback, useMemo, useState, type ComponentProps } from "react";
import { Link2Off, PanelBottom, PanelRight, Square, X } from "lucide-react";
import { useTranslation } from "react-i18next";
import type { CardAction } from "../../../components/CardActionMenu";
import {
  TerminalPane,
  type PaneControl,
} from "../../../components/terminal/TerminalPane";
import { terminalPaneBounds } from "../../../lib/terminalPaneLayout";
import { cn } from "../../../utils";
import {
  markRemoteSeen,
  remoteViewer,
  type PaneRef,
  type Placement,
  type RemotePane,
  type RemoteSpace,
  type RemoteTab,
} from "./api";
import { turnKey } from "../../../hooks/useViewedTurn";
import {
  remoteScope,
  standaloneSpace,
  type RemoteLocation,
} from "./navigation";

export function RemoteTerminalTab({
  target,
  space,
  tab,
  activePane,
  onSelect,
  onSplit,
  onStop,
  onControl,
  disabled,
}: {
  target: RemoteLocation;
  space: RemoteSpace;
  tab: RemoteTab;
  activePane?: string;
  onSelect: (address: string) => void;
  /** Reports each terminal's control while its viewer is attached. */
  onControl: (address: string, control: PaneControl | null) => void;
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
          split={tab.panes.length > 1}
          splitAllowed={!disabled}
          active={
            activePane
              ? activePane === pane.address
              : tab.panes[0]?.address === pane.address
          }
          bounds={bounds[`hc:${pane.address}`]}
          onSelect={() => onSelect(pane.address)}
          onControl={(control) => onControl(pane.address, control)}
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
  split,
  splitAllowed,
  onSelect,
  onControl,
  onSplit,
  onStop,
}: {
  target: RemoteLocation;
  space: string;
  tab: string;
  pane: RemotePane;
  active: boolean;
  bounds: React.CSSProperties | undefined;
  split: boolean;
  splitAllowed: boolean;
  onSelect: () => void;
  onControl: (control: PaneControl | null) => void;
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
  const { address, identity, turn } = pane;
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
  const paneActions: CardAction[] = [
    ...(space === standaloneSpace
      ? []
      : [
          {
            key: "split-right",
            label: t("terminal.splitRight"),
            icon: <PanelRight size={14} />,
            separatorBefore: true,
            disabled: !splitAllowed,
            onSelect: () =>
              onSplit({
                placement: "split",
                anchor: ref,
                direction: "horizontal",
              }),
          },
          {
            key: "split-down",
            label: t("terminal.splitDown"),
            icon: <PanelBottom size={14} />,
            disabled: !splitAllowed,
            onSelect: () =>
              onSplit({
                placement: "split",
                anchor: ref,
                direction: "vertical",
              }),
          },
        ]),
    {
      key: "detach",
      label: t("herdr.remote.detach"),
      icon: <Link2Off size={14} />,
      onSelect: () => setDetached(true),
    },
    {
      key: "stop",
      label: t("herdr.remote.stopTerminal"),
      icon: <Square size={14} />,
      danger: true,
      separatorBefore: true,
      onSelect: () => onStop(ref),
    },
  ];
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
        split && active ? "border-accent" : "border-border-subtle",
        split &&
          !active &&
          "after:pointer-events-none after:absolute after:inset-0 after:z-[1] after:bg-[color:var(--terminal-background)] after:opacity-[0.15]",
      )}
      aria-label={pane.name}
    >
      {split && (
        <header
          className={cn(
            "flex shrink-0 items-center justify-between gap-1 border-b py-1 pl-2 pr-1 text-xs font-medium",
            active
              ? "border-accent-border bg-surface-active text-primary"
              : "border-border-subtle bg-bg-secondary text-muted",
          )}
        >
          <span className="min-w-0 truncate" title={pane.cwd || pane.name}>
            {pane.name}
          </span>
          <button
            type="button"
            className="app-button-ghost shrink-0 p-0.5"
            aria-label={t("herdr.remote.stopTerminal")}
            onClick={() => onStop(ref)}
          >
            <X size={12} />
          </button>
        </header>
      )}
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
          remoteTurn={
            pane.app && turn != null
              ? {
                  key: turnKey(remoteScope(target), address, identity, turn),
                  status: pane.display_status ?? pane.status,
                  acknowledge: () =>
                    markRemoteSeen(
                      session,
                      target.machine,
                      { address, identity },
                      turn,
                    ),
                }
              : undefined
          }
          active={active}
          paneActions={paneActions}
          onReady={onControl}
          onExit={() => setExited(true)}
        />
      )}
    </section>
  );
}
