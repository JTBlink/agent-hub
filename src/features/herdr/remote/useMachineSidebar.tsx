import { createPortal } from "react-dom";
import { SidebarVisibilityContext } from "../../../hooks/sidebarVisibility";
import {
  useContext,
  useLayoutEffect,
  useRef,
  useState,
  type ComponentProps,
} from "react";
import { useLocation, useNavigate } from "react-router-dom";
import type { useHerdrSnapshot } from "../hooks/useHerdrSnapshot";
import { HerdrSessionPicker } from "../components/HerdrSessionPicker";
import { MachineControls } from "./MachineControls";
import { MachineManager } from "./MachineManager";
import { RemoteSidebar } from "./RemoteSidebar";
import { RemoteMachineGroup } from "./RemoteMachineGroup";
import { requestRemoteWorkspaceAction, useRemoteStates } from "./remoteState";
import { useMachineFolds } from "./useMachineFolds";
import { useSessionCounts } from "../hooks/useSessionCounts";
import { useMachines } from "./useMachines";
import { useRemoteAgents, type MachineAgentLists } from "./useRemoteAgents";
import type { HerdrSidebarView } from "../components/HerdrSidebarViewTabs";
import type { Machine } from "./api";
import {
  standaloneSpace,
  remoteLocation,
  remoteScope,
  remoteUrl,
  type RemoteLocation,
} from "./navigation";

export function useMachineSidebar(
  active: boolean,
  remote: RemoteLocation | null,
  source: ReturnType<typeof useHerdrSnapshot>,
  localWorkspaces: NonNullable<
    ComponentProps<typeof RemoteSidebar>["localWorkspaces"]
  > & { onCreate?: () => void; onRemoteSelect: () => void },
  localAgents: MachineAgentLists & { view: HerdrSidebarView },
  standalone: { hasLocal: boolean; onToggle: () => void },
) {
  const { pathname, search } = useLocation();
  const navigate = useNavigate();
  const localRoute = useRef("/terminal");
  const remotePlaces = useRef(new Map<string, RemoteLocation>());
  const [dialog, setDialog] = useState<"add" | "manage">();
  useLayoutEffect(() => {
    const location = remoteLocation(pathname, search);
    if (location) remotePlaces.current.set(remoteScope(location), location);
    else localRoute.current = pathname + search;
  }, [pathname, search]);

  const { inventory, coreMissing, coreSession } = source;
  const session = remote?.session ?? source.session;
  const available =
    !!remote || (!!inventory?.installed && coreSession && !coreMissing);
  const machines = useMachines(active && available, session);
  const openRemote = (
    target: RemoteLocation,
    replace = false,
    newSpace = false,
  ) => {
    // Selecting the remote route already on screen does not change the URL.
    localWorkspaces.onRemoteSelect();
    void navigate(remoteUrl(target), {
      replace,
      state: { preserveSidebar: true, remoteNewSpace: newSpace },
    });
  };
  const agents = useRemoteAgents(
    session,
    available ? machines.machines : [],
    remote,
    localAgents,
    openRemote,
  );
  const summaries = useSessionCounts(
    active,
    source,
    localAgents.showStandalone,
    agents,
  );
  const hasStandalone = standalone.hasLocal || agents.hasStandalone;
  const selectMachine = (machine: Machine) => {
    const target = { session, machine };
    openRemote(remotePlaces.current.get(remoteScope(target)) ?? target);
  };
  const openLocal = () => {
    if (remote)
      void navigate(localRoute.current, { state: { preserveSidebar: true } });
  };
  const update = (values: Machine[]) => {
    machines.accept(values);
    machines.refresh();

    if (!remote) return;
    const matches = values.filter(
      (machine) =>
        machine.id === remote.machine.id &&
        machine.session === remote.machine.session,
    );
    if (!matches.length) openLocal();
    else if (matches.length === 1 && matches[0].name !== remote.machine.name)
      openRemote({ ...remote, machine: matches[0] }, true);
  };
  const manager = dialog && (
    <MachineManager
      key={JSON.stringify([session, dialog])}
      session={session}
      machines={machines.machines}
      pins={machines.pins}
      localRunning={
        !!inventory?.sessions.find((item) => item.name === session)?.running
      }
      error={machines.error}
      onChange={update}
      onUse={selectMachine}
      onBack={() => setDialog(undefined)}
      refresh={machines.refresh}
      initialMachine={remote?.machine}
      startAdding={dialog === "add"}
    />
  );
  const slot = useContext(SidebarVisibilityContext)?.branchContainer;
  const controls = (
    <MachineControls
      compact={!!slot}
      localHostname={inventory?.local_hostname}
      machines={machines.machines}
      selected={remote?.machine}
      onAdd={() => setDialog("add")}
      onManage={() => setDialog("manage")}
      onSelect={(machine) => {
        if (!machine) return openLocal();
        selectMachine(machine);
      }}
    />
  );
  const footer = available && (
    <>
      {slot ? active && createPortal(controls, slot) : controls}
      {manager}
    </>
  );
  const folds = useMachineFolds(
    session,
    available ? machines.machines : [],
    remote?.machine,
  );
  const localGroup =
    available && machines.machines.length
      ? {
          session,
          hostname: inventory?.local_hostname,
          folded: folds.isFolded(),
          connected: !!inventory?.sessions.find(
            (item) => item.name === source.session,
          )?.running,
          onFold: () => folds.toggle(),
          onCreate: remote ? undefined : localWorkspaces.onCreate,
        }
      : undefined;
  const readLayout = useRemoteStates();
  let firstRemote: (() => void) | undefined;
  for (const machine of available ? machines.machines : []) {
    if (machine.state !== "connected" || folds.isFolded(machine)) continue;
    const target = { session, machine };
    const { value, error } = readLayout(remoteScope(target));
    const space = value?.spaces.find((item) => item.id !== standaloneSpace);
    if (!error && space) {
      firstRemote = () => openRemote({ ...target, space: space.id });
      break;
    }
  }
  const groups =
    available && machines.machines.length
      ? machines.machines.map((machine) => {
          const target = { machine, session };
          const scope = remoteScope(target);
          const selected =
            remote && remoteScope(remote) === scope ? remote : undefined;
          return (
            <RemoteMachineGroup
              key={scope}
              machine={machine}
              session={session}
              selected={selected}
              showStandalone={localAgents.showStandalone}
              active={active}
              folded={folds.isFolded(machine)}
              onFold={() => folds.toggle(machine)}
              onOpen={(space) => openRemote({ ...target, space })}
              onClosed={(space) => {
                if (remotePlaces.current.get(scope)?.space === space)
                  remotePlaces.current.delete(scope);
                if (selected?.space === space) openRemote(target, true);
              }}
              onCreate={() => {
                if (selected) requestRemoteWorkspaceAction(scope, "newSpace");
                else openRemote(target, false, true);
              }}
            />
          );
        })
      : undefined;
  const content = remote && (
    <div className="flex h-full min-h-0 flex-col" aria-label="Herdr">
      <RemoteSidebar
        target={remote}
        workspaceGroups={groups}
        localGroup={localGroup}
        localWorkspaces={groups ? localWorkspaces : undefined}
        onManage={() => setDialog("manage")}
        view={localAgents.view}
        viewTabs={agents.viewTabs}
        showStandalone={localAgents.showStandalone}
        onToggleStandalone={hasStandalone ? standalone.onToggle : undefined}
        agents={agents.list}
        picker={
          <HerdrSessionPicker
            summaries={summaries}
            session={session}
            inventory={inventory}
            disabled={false}
            onChange={(next) => {
              source.setSession(next);
              openLocal();
            }}
          />
        }
        onOpen={(space) => openRemote({ ...remote, space })}
      />
      {footer}
    </div>
  );
  return {
    firstRemote,
    recovery: {
      machines: available ? machines.machines : [],
      session,
      onOpen: openRemote,
    },
    summaries,
    content,
    footer,
    groups,
    localGroup,
    agents,
    hasStandalone,
  };
}
