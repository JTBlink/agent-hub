import { useEffect, useReducer, useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import {
  ArrowLeft,
  ArrowRight,
  Bot,
  Plus,
  RefreshCw,
  Server,
  TerminalSquare,
} from "lucide-react";
import { useTranslation } from "react-i18next";
import { ConfirmDialog } from "../../../components/ConfirmDialog";
import { CardActionMenu } from "../../../components/CardActionMenu";
import { TERMINAL_PANE_LIMIT } from "../../../lib/terminalPaneLayout";
import { getErrorMessage } from "../../../lib/error";
import { cn } from "../../../utils";
import {
  moveRemoteTab,
  remoteSnapshot,
  spawnRemote,
  stopRemote,
  type PaneRef,
  type Placement,
  type RemoteSpace,
  type SpawnRequest,
} from "./api";
import {
  remoteLocation,
  remoteScope,
  remoteUrl,
  standaloneSpace,
  type RemoteLocation,
} from "./navigation";
import { publishRemoteState, useRemoteState } from "./remoteState";
import { RemoteTerminalTab } from "./RemoteTerminalTab";
import { RemoteLaunchDialog } from "./RemoteLaunchDialog";

const NEW_SPACE = { placement: "space", name: "", directory: "" } as const;
const pendingLaunches = new Map<
  string,
  { request: SpawnRequest; message: string }
>();

function remoteSpaceName(space: RemoteSpace, standalone: string) {
  return space.id === standaloneSpace
    ? standalone
    : space.name || space.folder || space.id;
}

export function RemoteWorkspaceRoute() {
  const { pathname, search } = useLocation();
  const { t } = useTranslation();
  const target = remoteLocation(pathname, search);
  return target ? (
    <RemoteWorkspace key={remoteScope(target)} target={target} />
  ) : (
    <p role="alert" className="p-4 text-sm text-danger">
      {t("herdr.remote.missingMachine")}
    </p>
  );
}

function RemoteWorkspace({ target }: { target: RemoteLocation }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const scope = remoteScope(target);
  const session = target.session;
  const { id, name, session: remoteSession } = target.machine;
  const { value, error } = useRemoteState(scope);
  const [revision, refresh] = useReducer((value: number) => value + 1, 0);
  const [checked, setChecked] = useState(false);
  const [busy, setBusy] = useState(false);
  const activeRequest = useRef(false);
  const [failure, setFailure] = useState("");
  const [launch, setLaunch] = useState<"space" | "agent">();
  const [ending, setEnding] = useState<PaneRef>();
  const [pending, setPending] = useState(() => pendingLaunches.get(scope));
  const latest = useRef(target);
  latest.current = target;
  const mounted = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  useEffect(() => {
    let closed = false;
    let running = false;
    let timer: ReturnType<typeof setTimeout>;
    const poll = async (force = false) => {
      if (closed || running) return;
      running = true;
      try {
        if (force || document.visibilityState !== "hidden") {
          const snapshot = await remoteSnapshot(session, {
            id,
            name,
            session: remoteSession,
          });
          if (!closed) {
            publishRemoteState(scope, { value: snapshot });
            setChecked(true);
          }
        }
      } catch (cause) {
        if (!closed) {
          // A failed refresh leaves the last verified layout available to browse.
          publishRemoteState(scope, {
            error: getErrorMessage(cause, String(cause)),
          });
          setChecked(true);
        }
      } finally {
        running = false;
        if (!closed) timer = setTimeout(() => void poll(), 2000);
      }
    };
    const wake = () => {
      clearTimeout(timer);
      void poll();
    };
    void poll(true);
    document.addEventListener("visibilitychange", wake);
    return () => {
      closed = true;
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", wake);
    };
  }, [id, name, remoteSession, scope, session, revision]);
  const machine = value?.machine ?? target.machine;
  const spaces = value?.spaces ?? [];
  const space =
    spaces.find((space) => space.id === target.space) ??
    (target.space ? undefined : spaces[0]);
  const tabs = space?.tabs ?? [];
  const tab = tabs.find((tab) => tab.id === target.tab) ?? tabs[0];
  const tabIndex = tab ? tabs.indexOf(tab) : -1;
  const activePane = tab?.panes.find(
    (pane) => pane.address === target.pane,
  )?.address;
  const writable = checked && !!value && !error;
  const launchDisabled = !writable || busy || !!pending;
  const tabPlacement: Placement | undefined =
    space && space.id !== standaloneSpace
      ? { placement: "tab", space: space.id, after: tab?.id }
      : undefined;
  const open = (space?: string, tab?: string, pane?: string, replace = false) =>
    void navigate(
      remoteUrl({ session, machine: target.machine, space, tab, pane }),
      { replace, state: { preserveSidebar: true } },
    );

  async function submit(request: SpawnRequest, recoverOnly = false) {
    if (!writable || activeRequest.current) return;
    activeRequest.current = true;
    setBusy(true);
    setFailure("");
    const requested = latest.current;
    try {
      const outcome = await spawnRemote(session, machine, request, recoverOnly);
      if (outcome.status === "uncertain") {
        // The receipt is sufficient for reconciliation. Do not retain the Agent prompt.
        const receipt = {
          request: { token: request.token, destination: request.destination },
          message: outcome.message,
        };
        pendingLaunches.set(scope, receipt);
        if (mounted.current) setPending(receipt);
      } else {
        pendingLaunches.delete(scope);
        if (mounted.current) {
          setPending(undefined);
          if (requested === latest.current)
            open(outcome.space, outcome.tab, outcome.address);
        }
      }
    } finally {
      activeRequest.current = false;
      if (mounted.current) {
        setBusy(false);
        refresh();
      }
    }
  }

  function launchShell(destination: Placement) {
    if (launchDisabled) return;
    void submit({ token: crypto.randomUUID(), destination }).catch((error) =>
      setFailure(getErrorMessage(error, t("common.error"))),
    );
  }

  async function moveTab(anchor: string, before: boolean) {
    if (!space || !tab || !writable || activeRequest.current) return;
    activeRequest.current = true;
    setBusy(true);
    setFailure("");
    try {
      await moveRemoteTab(session, machine, {
        space: space.id,
        tab: tab.id,
        anchor,
        before,
      });
      if (mounted.current && target === latest.current && !target.tab)
        open(space.id, tab.id, target.pane, true);
    } catch (error) {
      if (mounted.current)
        setFailure(getErrorMessage(error, t("common.error")));
    } finally {
      activeRequest.current = false;
      if (mounted.current) {
        setBusy(false);
        refresh();
      }
    }
  }

  async function confirmEnd() {
    if (!ending || !writable || activeRequest.current) return false;
    activeRequest.current = true;
    setFailure("");
    try {
      await stopRemote(session, machine, ending);
      refresh();
    } catch (error) {
      setFailure(getErrorMessage(error, t("common.error")));
      refresh();
      return false;
    } finally {
      activeRequest.current = false;
    }
  }

  return (
    <section
      className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden"
      aria-label={machine.name}
    >
      <header className="flex min-h-9 shrink-0 flex-wrap items-center gap-2 border-b border-border-subtle px-3 py-1">
        <Server size={15} className="shrink-0 text-muted" />
        <span
          className="max-w-48 truncate text-sm font-medium"
          title={machine.name}
        >
          {machine.name}
        </span>
        {space && (
          <span
            className="min-w-0 flex-1 truncate text-xs text-muted"
            title={space.folder}
          >
            {remoteSpaceName(space, t("herdr.remote.standalone"))}
          </span>
        )}
        <div className="ml-auto flex shrink-0 items-center gap-1">
          <button
            type="button"
            className="app-button-ghost inline-flex items-center gap-1 px-2 py-1 text-xs"
            disabled={launchDisabled}
            onClick={() => setLaunch("space")}
          >
            <Plus size={13} />
            {t("herdr.newSpace")}
          </button>
          {tabPlacement && (
            <button
              type="button"
              className="app-button-ghost inline-flex items-center gap-1 px-2 py-1 text-xs"
              disabled={launchDisabled}
              onClick={() => setLaunch("agent")}
            >
              <Bot size={14} />
              {t("herdr.remote.startAgent")}
            </button>
          )}
          <button
            type="button"
            className="app-button-ghost p-1.5"
            aria-label={t("common.retry")}
            onClick={refresh}
          >
            <RefreshCw size={13} />
          </button>
        </div>
      </header>
      {error && (
        <div
          role="status"
          className="shrink-0 border-b border-border-subtle bg-bg-secondary px-3 py-2 text-xs text-warning"
        >
          <span className="font-medium">{t("herdr.remote.offlineLayout")}</span>
          <span className="ml-2 break-words text-muted">{error}</span>
        </div>
      )}
      {failure && !ending && (
        <p
          role="alert"
          className="shrink-0 break-words px-3 py-2 text-xs text-danger"
        >
          {failure}
        </p>
      )}
      {pending && (
        <div
          role="status"
          className="flex shrink-0 flex-wrap items-center gap-2 border-b border-border-subtle px-3 py-2 text-xs"
        >
          <p className="min-w-0 flex-1 break-words text-warning">
            {t("herdr.remote.unconfirmed")} {pending.message}
          </p>
          <button
            type="button"
            className="app-button-ghost px-2 py-1"
            disabled={!writable || busy}
            onClick={() =>
              void submit(pending.request, true).catch((error) =>
                setFailure(getErrorMessage(error, t("common.error"))),
              )
            }
          >
            {t("herdr.remote.checkLaunch")}
          </button>
          <button
            type="button"
            className="app-button-ghost px-2 py-1"
            disabled={busy}
            onClick={() => {
              pendingLaunches.delete(scope);
              setPending(undefined);
            }}
          >
            {t("herdr.remote.clearReceipt")}
          </button>
        </div>
      )}
      {!!spaces.length && (
        <nav
          aria-label={t("herdr.workspaces")}
          className="flex shrink-0 gap-1 overflow-x-auto border-b border-border-subtle px-2"
        >
          {spaces.map((item) => (
            <button
              key={item.id}
              type="button"
              className={cn(
                "app-button-ghost max-w-56 shrink-0 truncate px-2 py-1.5 text-xs",
                item.id === space?.id && "bg-surface-active",
              )}
              aria-current={item.id === space?.id ? "page" : undefined}
              title={item.folder}
              onClick={() => open(item.id)}
            >
              {remoteSpaceName(item, t("herdr.remote.standalone"))}
            </button>
          ))}
        </nav>
      )}
      {space && (
        <div
          role="tablist"
          aria-label={t("terminal.sessions")}
          className="flex min-h-8 shrink-0 overflow-x-auto border-b border-border-subtle"
        >
          {tabs.map((item) => (
            <button
              key={item.id}
              type="button"
              role="tab"
              aria-selected={item.id === tab?.id}
              className={cn(
                "max-w-56 shrink-0 truncate border-b-2 border-transparent px-3 text-xs text-muted",
                item.id === tab?.id && "border-accent text-primary",
              )}
              onClick={() => open(space.id, item.id)}
            >
              {item.name || item.panes[0]?.name || item.id}
            </button>
          ))}
          {tabPlacement && (
            <button
              type="button"
              className="app-button-ghost px-2"
              aria-label={t("herdr.remote.newTerminal")}
              disabled={launchDisabled}
              onClick={() => launchShell(tabPlacement)}
            >
              <Plus size={14} />
            </button>
          )}
          {tabPlacement && tabIndex >= 0 && tabs.length > 1 && (
            <CardActionMenu
              label={t("terminal.tabActions")}
              disabled={!writable || busy}
              actions={[
                {
                  key: "left",
                  label: t("herdr.remote.moveLeft"),
                  icon: <ArrowLeft size={14} />,
                  disabled: tabIndex === 0,
                  onSelect: () => {
                    const anchor = tabs[tabIndex - 1];
                    if (anchor) void moveTab(anchor.id, true);
                  },
                },
                {
                  key: "right",
                  label: t("herdr.remote.moveRight"),
                  icon: <ArrowRight size={14} />,
                  disabled: tabIndex === tabs.length - 1,
                  onSelect: () => {
                    const anchor = tabs[tabIndex + 1];
                    if (anchor) void moveTab(anchor.id, false);
                  },
                },
              ]}
            />
          )}
        </div>
      )}
      {tab && space && writable ? (
        <RemoteTerminalTab
          key={JSON.stringify([space.id, tab.id])}
          target={{ ...target, machine }}
          space={space}
          tab={{ ...tab, panes: tab.panes.slice(0, TERMINAL_PANE_LIMIT) }}
          activePane={activePane}
          onSelect={(pane) => {
            if (pane !== (activePane || tab.panes[0]?.address))
              open(space.id, tab.id, pane, true);
          }}
          onSplit={launchShell}
          onStop={(pane) => {
            setFailure("");
            setEnding(pane);
          }}
          disabled={
            busy || !!pending || tab.panes.length >= TERMINAL_PANE_LIMIT
          }
        />
      ) : (
        <div
          role="status"
          className="m-auto flex max-w-md flex-col items-center gap-2 p-4 text-center text-sm text-muted"
        >
          <TerminalSquare size={22} aria-hidden />
          {t(
            !checked
              ? "common.loading"
              : error
                ? "herdr.remote.viewerOffline"
                : space
                  ? "herdr.remote.noTerminals"
                  : target.space
                    ? "herdr.workspaceUnavailable"
                    : "herdr.remote.noSpaces",
          )}
        </div>
      )}
      {launch && (
        <RemoteLaunchDialog
          target={{ ...target, machine }}
          destination={
            launch === "agent" && tabPlacement ? tabPlacement : NEW_SPACE
          }
          mode={launch}
          disabled={launchDisabled}
          onClose={() => setLaunch(undefined)}
          onSubmit={submit}
        />
      )}
      {ending && (
        <ConfirmDialog
          open
          title={t("herdr.remote.stopTerminal")}
          message={t("herdr.remote.stopTerminalHelp", {
            machine: machine.name,
            terminal: ending.address,
          })}
          confirmLabel={t("herdr.remote.stopTerminal")}
          confirmDisabled={!writable}
          onConfirm={confirmEnd}
          onClose={() => setEnding(undefined)}
        >
          {failure && (
            <p role="alert" className="break-words text-xs text-danger">
              {failure}
            </p>
          )}
        </ConfirmDialog>
      )}
    </section>
  );
}
