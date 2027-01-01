import { rememberRemoteProject } from "../../../lib/recentRemoteProjects";
import { remoteSpacePresentation } from "./workspacePresentation";
import { useEffect, useReducer, useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { TerminalSquare } from "lucide-react";
import { useTranslation } from "react-i18next";
import { ConfirmDialog } from "../../../components/ConfirmDialog";
import type { PaneControl } from "../../../components/terminal/TerminalPane";
import { TERMINAL_PANE_LIMIT } from "../../../lib/terminalPaneLayout";
import { getErrorMessage } from "../../../lib/error";
import { isCodexGoal } from "../../../lib/terminalToolbar";
import {
  moveRemoteTab,
  remoteSnapshot,
  spawnRemote,
  stopRemote,
  type PaneRef,
  type Placement,
  type SpawnRequest,
} from "./api";
import {
  remoteLocation,
  remoteScope,
  remoteUrl,
  standaloneSpace,
  type RemoteLocation,
} from "./navigation";
import {
  beginRemoteRead,
  subscribeRemoteWorkspaceActions,
  useRemoteState,
} from "./remoteState";
import { followHerdr, refreshDelay } from "../lib/herdrRefresh";
import { RemoteWorkspaceToolbar } from "./RemoteWorkspaceToolbar";
import { RemoteTerminalTab } from "./RemoteTerminalTab";
import { RemoteLaunchDialog } from "./RemoteLaunchDialog";
import { RemoteShortcutBar } from "./RemoteShortcutBar";
import {
  RemoteResourceButtons,
  RemoteResources,
  type RemoteResource,
} from "./RemoteResources";

const NEW_SPACE = { placement: "space", name: "", directory: "" } as const;
const pendingLaunches = new Map<
  string,
  { request: SpawnRequest; message: string; unsent: boolean }
>();

export function RemoteWorkspaceRoute() {
  const { pathname, search, state } = useLocation();
  const navigate = useNavigate();
  useEffect(() => {
    if (state?.remoteNewSpace === true)
      void navigate(pathname + search, {
        replace: true,
        state: { preserveSidebar: true },
      });
  }, [navigate, pathname, search, state]);
  const { t } = useTranslation();
  const target = remoteLocation(pathname, search);
  return target ? (
    <RemoteWorkspace
      key={remoteScope(target)}
      target={target}
      autoCreate={state?.remoteNewSpace === true}
    />
  ) : (
    <p role="alert" className="p-4 text-sm text-danger">
      {t("herdr.remote.missingMachine")}
    </p>
  );
}

function RemoteWorkspace({
  target,
  autoCreate,
}: {
  target: RemoteLocation;
  autoCreate: boolean;
}) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const scope = remoteScope(target);
  const session = target.session;
  const { id, name, session: remoteSession } = target.machine;
  const { space: focusedSpace, tab: focusedTab, pane: focusedPane } = target;
  const { value, error } = useRemoteState(scope);
  const [revision, refresh] = useReducer((value: number) => value + 1, 0);
  const [checked, setChecked] = useState(false);
  const [busy, setBusy] = useState(false);
  const activeRequest = useRef(false);
  const [failure, setFailure] = useState("");
  const [launch, setLaunch] = useState<"space" | "agent">();
  const createOnReady = useRef(autoCreate);
  const [ending, setEnding] = useState<PaneRef>();
  const [resource, setResource] = useState<RemoteResource>();
  const [newDirectory, setNewDirectory] = useState("");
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
    const follow = followHerdr({
      session,
      scope: name,
      delay: () => refreshDelay(session, 2000),
      read: async (reason) => {
        if (reason !== "requested" && document.visibilityState === "hidden")
          return;
        const finish = beginRemoteRead(scope);
        try {
          const snapshot = await remoteSnapshot(
            session,
            { id, name, session: remoteSession },
            { space: focusedSpace, tab: focusedTab, pane: focusedPane },
            reason === "pushed",
          );
          if (finish(closed ? undefined : { value: snapshot }) && !closed)
            setChecked(true);
        } catch (cause) {
          // A failed refresh leaves the last verified layout available to browse.
          const error = getErrorMessage(cause, String(cause));
          if (finish(closed ? undefined : { error }) && !closed)
            setChecked(true);
        }
      },
    });
    const wake = () => follow.refresh();
    document.addEventListener("visibilitychange", wake);
    return () => {
      closed = true;
      follow.stop();
      document.removeEventListener("visibilitychange", wake);
    };
  }, [
    id,
    name,
    remoteSession,
    scope,
    session,
    revision,
    focusedSpace,
    focusedTab,
    focusedPane,
  ]);
  const machine = value?.machine ?? target.machine;
  const spaces = value?.spaces ?? [];
  const space =
    spaces.find((space) => space.id === target.space) ??
    (target.space ? undefined : spaces[0]);
  const tabs = space?.tabs ?? [];
  const tab = tabs.find((tab) => tab.id === target.tab) ?? tabs[0];
  const activePane = tab?.panes.find(
    (pane) => pane.address === target.pane,
  )?.address;
  const writable = checked && !!value && !error;
  useEffect(() => {
    if (!writable || !space || space.id === standaloneSpace) return;
    const { directory, label } = remoteSpacePresentation(space, {
      standalone: t("herdr.remote.standalone"),
      unnamed: t("herdr.remote.unnamedSpace"),
    });
    if (directory)
      rememberRemoteProject({
        url: remoteUrl({
          session,
          machine: { id, name, session: remoteSession },
          space: space.id,
        }),
        name: `${label} · ${name}`,
        path: directory,
      });
  }, [writable, space, session, id, name, remoteSession, t]);
  const launchDisabled = !writable || busy || !!pending;
  const controls = useRef(new Map<string, PaneControl>());
  const shown =
    writable && space
      ? (tab?.panes.find((pane) => pane.address === activePane) ??
        tab?.panes[0])
      : undefined;

  function placementAfter(after?: string): Placement | undefined {
    if (!space || space.id === standaloneSpace) return;
    const pane =
      after === tab?.id
        ? shown
        : tabs.find((item) => item.id === after)?.panes[0];
    return {
      placement: "tab",
      space: space.id,
      after,
      anchor:
        after && pane
          ? {
              space: space.id,
              tab: after,
              address: pane.address,
              identity: pane.identity,
            }
          : undefined,
    };
  }
  const tabPlacement = placementAfter(tab?.id);
  const open = (space?: string, tab?: string, pane?: string, replace = false) =>
    void navigate(
      remoteUrl({ session, machine: target.machine, space, tab, pane }),
      { replace, state: { preserveSidebar: true } },
    );

  const resourceTarget =
    space && space.id !== standaloneSpace
      ? { space: space.id, session, machine }
      : undefined;
  const openDirectory = (directory: string) => {
    const existing = spaces.find((item) => item.folder === directory);
    if (existing) open(existing.id);
    else {
      setNewDirectory(directory);
      setLaunch("space");
    }
  };

  async function submit(request: SpawnRequest, recoverOnly = false) {
    if (
      !writable ||
      activeRequest.current ||
      (!recoverOnly && pendingLaunches.has(scope))
    )
      throw new Error(t("terminalToolbar.unavailable"));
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
          // Text is typed only after a confirmed launch, so it never went out.
          unsent: recoverOnly
            ? !!pending?.unsent
            : !!request.command ||
              isCodexGoal(
                request.agent?.selection.agent,
                request.agent?.selection.prompt,
              ),
        };
        pendingLaunches.set(scope, receipt);
        if (mounted.current) setPending(receipt);
      } else {
        pendingLaunches.delete(scope);
        if (mounted.current) {
          setPending(undefined);
          if (requested === latest.current)
            open(outcome.space, outcome.tab, outcome.address);
          const warning =
            recoverOnly && pending?.unsent
              ? t("herdr.remote.textNotSent")
              : outcome.warning;
          if (warning) setFailure(warning);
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

  const newSpace = { ...NEW_SPACE, directory: shown?.cwd ?? "" };
  function launchShell(destination: Placement) {
    if (launchDisabled) return;
    void submit({ token: crypto.randomUUID(), destination }).catch((error) =>
      setFailure(getErrorMessage(error, t("common.error"))),
    );
  }

  useEffect(() => {
    if (createOnReady.current && !launchDisabled) {
      createOnReady.current = false;
      launchShell(NEW_SPACE);
    }
  });

  useEffect(() =>
    subscribeRemoteWorkspaceActions(scope, (action) => {
      if (action === "refresh") refresh();
      if (action === "newSpace") launchShell(newSpace);
    }),
  );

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
      <RemoteWorkspaceToolbar
        machineName={machine.name}
        spaces={spaces}
        space={space}
        tab={tab}
        activePane={activePane}
        canEdit={writable && !busy}
        canLaunch={!launchDisabled}
        onOpen={open}
        onNew={(after) => {
          const destination = placementAfter(after);
          if (destination) launchShell(destination);
        }}
        onNewSpace={() => launchShell(newSpace)}
        onAgent={() => setLaunch("agent")}
        onMove={(anchor, before) => void moveTab(anchor, before)}
        onClose={(item) => {
          const pane = item.panes[0];
          if (space && pane && item.panes.length === 1) {
            setFailure("");
            setEnding({
              space: space.id,
              tab: item.id,
              address: pane.address,
              identity: pane.identity,
            });
          }
        }}
        onRefresh={refresh}
        resourceActions={
          resourceTarget && (
            <RemoteResourceButtons active={resource} onChange={setResource} />
          )
        }
      />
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
      <div className="flex min-h-0 min-w-0 flex-1 overflow-hidden">
        <div className="flex min-h-0 min-w-0 flex-1 flex-col">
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
              onControl={(address, control) => {
                if (control) controls.current.set(address, control);
                else controls.current.delete(address);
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
        </div>
        {resource && resourceTarget && space && (
          <RemoteResources
            key={space.id}
            target={resourceTarget}
            folder={space.folder}
            view={resource}
            onClose={() => setResource(undefined)}
            onOpenDirectory={openDirectory}
          />
        )}
      </div>
      <RemoteShortcutBar
        session={session}
        machine={machine}
        pane={
          shown &&
          space && {
            space: space.id,
            tab: tab.id,
            address: shown.address,
            identity: shown.identity,
            app: shown.app,
            cwd: shown.cwd,
          }
        }
        tabs={tabs}
        destination={tabPlacement ?? newSpace}
        canLaunch={!launchDisabled}
        canSplit={
          !launchDisabled &&
          !!shown &&
          !!tabPlacement &&
          tab.panes.length < TERMINAL_PANE_LIMIT
        }
        control={() => (shown && controls.current.get(shown.address)) || null}
        onSpawn={submit}
        onReveal={(tab, address) => open(space?.id, tab, address)}
        onShell={launchShell}
        onStop={(pane) => {
          setFailure("");
          setEnding(pane);
        }}
        onError={setFailure}
      />
      {launch && (
        <RemoteLaunchDialog
          target={{ ...target, machine }}
          destination={
            launch === "agent" && tabPlacement
              ? tabPlacement
              : { ...NEW_SPACE, directory: newDirectory }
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
