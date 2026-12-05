import { Fragment, useEffect, useId } from "react";
import { useTranslation } from "react-i18next";
import { HerdrMachineGroupHeading } from "../components/HerdrMachineGroupHeading";
import type { HerdrWorkspace } from "../lib/herdrControlApi";
import { groupHerdrWorkspaces } from "../lib/herdrWorkspaces";
import { HerdrWorkspaceRow } from "../components/HerdrWorkspaceRow";
import { remoteSnapshot, type Machine } from "./api";
import { remoteScope, type RemoteLocation } from "./navigation";
import { machineStatus } from "./machineStatus";
import { publishRemoteState, useRemoteState } from "./remoteState";
import { remoteWorkspaceRow } from "./workspacePresentation";

export function RemoteMachineGroup({
  machine,
  session,
  selected,
  active,
  folded,
  onFold,
  onOpen,
  onCreate,
}: {
  machine: Machine;
  session: string;
  selected?: RemoteLocation;
  active: boolean;
  folded: boolean;
  onFold: () => void;
  onOpen: (space: string) => void;
  onCreate: () => void;
}) {
  const { t } = useTranslation();
  const id = useId();
  const scope = remoteScope({ session, machine });
  const { value, error } = useRemoteState(scope);
  const connected = machine.state === "connected";
  const { id: machineId, name, session: remoteSession } = machine;
  useEffect(() => {
    if (!active || folded || !connected || selected) return;
    let closed = false;
    let next: ReturnType<typeof setTimeout>;
    const load = async () => {
      try {
        if (document.visibilityState !== "hidden") {
          const value = await remoteSnapshot(session, {
            id: machineId,
            name,
            session: remoteSession,
          });
          if (!closed) publishRemoteState(scope, { value });
        }
      } catch {
        if (!closed) publishRemoteState(scope, { error: "unavailable" });
      } finally {
        if (!closed) next = setTimeout(() => void load(), 12000);
      }
    };
    void load();
    return () => {
      closed = true;
      clearTimeout(next);
    };
  }, [
    active,
    folded,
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
  const spaces = value?.spaces ?? [];
  const selectedId = selected?.space ?? (selected ? spaces[0]?.id : undefined);
  const key = (space: string) => `hc:space/${machineId}/${space}`;
  const ids = new Map(spaces.map((space) => [key(space.id), space.id]));
  const { roots, children } = groupHerdrWorkspaces(
    spaces.map((space) => remoteWorkspaceRow(space, key(space.id), labels)),
  );
  const renderSpace = (workspace: HerdrWorkspace, linked = false) => {
    const space = ids.get(workspace.workspace_id);
    if (!space) return null;
    return (
      <HerdrWorkspaceRow
        key={workspace.workspace_id}
        workspace={workspace}
        selected={space === selectedId}
        disabled={false}
        connector={linked ? "branch" : undefined}
        onOpen={() => onOpen(space)}
      />
    );
  };
  return (
    <section className="mt-2" aria-label={name}>
      <HerdrMachineGroupHeading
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
                : t(value ? "herdr.remote.noSpaces" : "common.loading")}
          </p>
        )}
      </div>
    </section>
  );
}
