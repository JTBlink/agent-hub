import { Fragment, useEffect, useId, useState } from "react";
import { toast } from "sonner";
import { useTranslation } from "react-i18next";
import { HerdrMachineGroupHeading } from "../components/HerdrMachineGroupHeading";
import type { HerdrWorkspace } from "../lib/herdrControlApi";
import { groupHerdrWorkspaces } from "../lib/herdrWorkspaces";
import { HerdrWorkspaceRow } from "../components/HerdrWorkspaceRow";
import {
  HerdrSpaceDialog,
  type HerdrSpaceDialogRequest,
} from "../components/HerdrSpaceDialog";
import {
  remoteSpaceColorKey,
  setHerdrSpaceColor,
  useHerdrSpaceColors,
} from "../hooks/useHerdrSpaceColors";
import {
  herdrSpaceColorAction,
  type HerdrSpaceColor,
} from "../lib/herdrSpaceColors";
import type { HerdrSpaceAction } from "../lib/herdrControlApi";
import { getErrorMessage } from "../../../lib/error";
import { manageRemoteSpace, remoteSnapshot, type Machine } from "./api";
import {
  remoteScope,
  standaloneSpace,
  visibleRemoteSpaces,
  type RemoteLocation,
} from "./navigation";
import { RemoteSpaceMenu } from "./RemoteSpaceMenu";
import { machineStatus } from "./machineStatus";
import { followHerdr } from "../lib/herdrRefresh";
import {
  beginRemoteRead,
  publishRemoteState,
  reloadRemoteState,
  useRemoteState,
} from "./remoteState";
import { remoteWorkspaceRow } from "./workspacePresentation";

export function RemoteMachineGroup({
  machine,
  session,
  selected,
  showStandalone,
  active,
  folded,
  onFold,
  onOpen,
  onClosed,
  onCreate,
}: {
  machine: Machine;
  session: string;
  selected?: RemoteLocation;
  showStandalone: boolean;
  active: boolean;
  folded: boolean;
  onFold: () => void;
  onOpen: (space: string) => void;
  onClosed: (space: string) => void;
  onCreate: () => void;
}) {
  const { t } = useTranslation();
  const id = useId();
  const scope = remoteScope({ session, machine });
  const { value, error } = useRemoteState(scope);
  const colorOf = useHerdrSpaceColors(session);
  const [dialog, setDialog] = useState<HerdrSpaceDialogRequest>();
  const [busy, setBusy] = useState(false);
  const connected = machine.state === "connected";
  const { id: machineId, name, session: remoteSession } = machine;
  useEffect(() => {
    // A folded machine still loads: its agents count in the Agent list.
    if (!active || !connected || selected) return;
    let closed = false;
    const follow = followHerdr({
      session,
      scope: name,
      delay: () => 12000,
      read: async (reason) => {
        if (document.visibilityState === "hidden") return;
        const finish = beginRemoteRead(scope);
        try {
          const value = await remoteSnapshot(
            session,
            { id: machineId, name, session: remoteSession },
            undefined,
            reason === "pushed",
          );
          finish(closed ? undefined : { value });
        } catch {
          finish(closed ? undefined : { error: "unavailable" });
        }
      },
    });
    return () => {
      closed = true;
      follow.stop();
    };
  }, [
    active,
    connected,
    selected,
    session,
    machineId,
    name,
    remoteSession,
    scope,
  ]);

  const status = t(machineStatus(machine.state));
  const labels = {
    standalone: t("herdr.remote.standalone"),
    unnamed: t("herdr.remote.unnamedSpace"),
  };
  const allSpaces = value?.spaces ?? [];
  const spaces = visibleRemoteSpaces(allSpaces, showStandalone);
  const selectedId =
    selected?.space ?? (selected ? allSpaces[0]?.id : undefined);
  const key = (space: string) => `hc:space/${machineId}/${space}`;
  const ids = new Map(spaces.map((space) => [key(space.id), space.id]));
  const { roots, children } = groupHerdrWorkspaces(
    spaces.map((space) => remoteWorkspaceRow(space, key(space.id), labels)),
  );
  const colorKey = (space: string) => remoteSpaceColorKey(machine, space);
  const setColor = (space: string, color?: HerdrSpaceColor) =>
    setHerdrSpaceColor(session, colorKey(space), color);
  const refresh = () => reloadRemoteState(scope, session, machine);
  const submit = async (
    action: HerdrSpaceAction,
    onError: (error: unknown) => void,
  ) => {
    if (action.action !== "rename" && action.action !== "close") return false;
    const space = ids.get(action.workspace_id);
    if (!space || busy) return false;
    setBusy(true);
    try {
      const running = await manageRemoteSpace(
        session,
        machine,
        action.action === "rename"
          ? { action: "rename", space, name: action.name }
          : { action: "close", space, confirmed: true },
      );
      if (action.action === "close") {
        if (value)
          publishRemoteState(scope, {
            value: {
              ...value,
              spaces: value.spaces.filter((item) => item.id !== space),
            },
          });
        void setColor(space).catch(() => {});
        onClosed(space);
        if (running.length)
          toast.warning(
            t("herdr.remote.closedWithTerminals", {
              terminals: running.join(", "),
            }),
          );
      }
      return true;
    } catch (cause) {
      onError(cause);
      return false;
    } finally {
      setBusy(false);
      void refresh();
    }
  };
  const renderSpace = (workspace: HerdrWorkspace, linked = false) => {
    const space = ids.get(workspace.workspace_id);
    if (!space) return null;
    const color = colorOf(colorKey(space));
    const editable = connected && !error && space !== standaloneSpace;
    const manage = (action: "rename" | "close") => () => {
      const target = spaces.find((item) => item.id === space);
      if (!target) return;
      const workspaceId = workspace.workspace_id;
      if (action === "rename") {
        // Keep automatic names automatic.
        setDialog({ action, workspaceId, label: target.name ?? "" });
        return;
      }
      const terminals = new Set(
        target.tabs.flatMap((tab) => tab.panes.map((pane) => pane.identity)),
      );
      setDialog({
        action,
        workspaceId,
        label: workspace.label,
        tabs: target.tabs.length,
        terminals: terminals.size,
      });
    };
    return (
      <RemoteSpaceMenu
        key={workspace.workspace_id}
        workspace={workspace}
        machineName={machine.name}
        colorAction={herdrSpaceColorAction(
          t,
          color,
          (next) =>
            void setColor(space, next).catch((cause) =>
              toast.error(getErrorMessage(cause, t("common.error"))),
            ),
        )}
        onRename={editable ? manage("rename") : undefined}
        onClose={editable ? manage("close") : undefined}
      >
        <HerdrWorkspaceRow
          workspace={workspace}
          selected={space === selectedId}
          disabled={false}
          connector={linked ? "branch" : undefined}
          color={color}
          onOpen={() => onOpen(space)}
        />
      </RemoteSpaceMenu>
    );
  };
  return (
    <section className="mt-2" aria-label={name}>
      <HerdrMachineGroupHeading
        session={session}
        machine={machine}
        name={name}
        listId={id}
        folded={folded}
        connected={connected}
        status={status}
        onFold={onFold}
        onCreate={connected ? onCreate : undefined}
      />
      <div id={id} hidden={folded} className="pl-1">
        {!folded &&
          roots.map((workspace) => (
            <Fragment key={workspace.workspace_id}>
              {renderSpace(workspace)}
              {(children.get(workspace.workspace_id) ?? []).map((child) => (
                <div key={child.workspace_id} className="pl-3">
                  {renderSpace(child, true)}
                </div>
              ))}
            </Fragment>
          ))}
        {!folded && (!connected || error || !spaces.length) && (
          <p role="status" className="px-2 py-1 text-xs text-muted">
            {!connected
              ? status
              : error
                ? t("herdr.remote.offlineLayout")
                : t(
                    allSpaces.length
                      ? "herdr.remote.standaloneHidden"
                      : value
                        ? "herdr.remote.noSpaces"
                        : "common.loading",
                  )}
          </p>
        )}
      </div>
      {dialog && (
        <HerdrSpaceDialog
          request={dialog}
          disabled={busy || !connected}
          onClose={() => setDialog(undefined)}
          submit={submit}
        />
      )}
    </section>
  );
}
