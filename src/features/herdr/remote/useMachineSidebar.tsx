import {
  useContext,
  useLayoutEffect,
  useRef,
  useState,
  type ComponentProps,
} from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { SidebarVisibilityContext } from "../../../hooks/sidebarVisibility";
import {
  activeSidebarPanel,
  type SidebarPanelRequest,
} from "../../../lib/sidebarSections";
import type { useHerdrSnapshot } from "../hooks/useHerdrSnapshot";
import { HerdrSessionPicker } from "../components/HerdrSessionPicker";
import { MachineControls } from "./MachineControls";
import { MachineManager } from "./MachineManager";
import { RemoteSidebar } from "./RemoteSidebar";
import { RemoteMachineGroup } from "./RemoteMachineGroup";
import { requestRemoteWorkspaceAction } from "./remoteState";
import { useMachines } from "./useMachines";
import type { Machine } from "./api";
import {
  remoteLocation,
  remoteScope,
  remoteUrl,
  type RemoteLocation,
} from "./navigation";

const foldKey = "agent-hub:herdr-machine-groups";
function readFolded(): Set<string> {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(foldKey) ?? "[]");
    return new Set(
      Array.isArray(value)
        ? value.filter((key): key is string => typeof key === "string")
        : [],
    );
  } catch {
    return new Set();
  }
}

export function useMachineSidebar(
  active: boolean,
  remote: RemoteLocation | null,
  source: ReturnType<typeof useHerdrSnapshot>,
  localWorkspaces: NonNullable<
    ComponentProps<typeof RemoteSidebar>["localWorkspaces"]
  > & { onCreate?: () => void },
  request?: SidebarPanelRequest,
) {
  const { pathname, search } = useLocation();
  const navigate = useNavigate();
  const sidebar = useContext(SidebarVisibilityContext);
  const localRoute = useRef("/terminal");
  const remotePlaces = useRef(new Map<string, RemoteLocation>());
  const [folded, setFolded] = useState(readFolded);
  const [dialog, setDialog] = useState<"add" | "manage">();
  const [closedRequest, setClosedRequest] = useState<number>();
  const action = request?.id === closedRequest ? undefined : request?.view;
  const external =
    action === "add-machine" || action === "manage-machines"
      ? request
      : undefined;
  const currentDialog = external
    ? action === "add-machine"
      ? "add"
      : "manage"
    : dialog;

  const back = () => {
    if (external) {
      setClosedRequest(external.id);
      const parent = activeSidebarPanel(pathname);
      if (parent) sidebar?.openSidebarPanel?.(parent);
    } else setDialog(undefined);
  };

  useLayoutEffect(() => {
    const location = remoteLocation(pathname, search);
    if (location) remotePlaces.current.set(remoteScope(location), location);
    else localRoute.current = pathname + search;
  }, [pathname, search]);

  const { inventory, coreMissing, coreSession } = source;
  const session = external?.source ?? remote?.session ?? source.session;
  const available =
    !!external ||
    !!remote ||
    (!!inventory?.installed && coreSession && !coreMissing);
  const machines = useMachines(active && available, session);
  const openRemote = (
    target: RemoteLocation,
    replace = false,
    newSpace = false,
  ) => {
    void navigate(remoteUrl(target), {
      replace,
      state: { preserveSidebar: true, remoteNewSpace: newSpace },
    });
  };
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
    external?.onChange?.();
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
  const manager = currentDialog && (
    <MachineManager
      key={JSON.stringify([session, currentDialog])}
      session={session}
      machines={machines.machines}
      localRunning={
        !!inventory?.sessions.find((item) => item.name === session)?.running
      }
      error={machines.error}
      onChange={update}
      onUse={external ? back : selectMachine}
      onBack={back}
      refresh={machines.refresh}
      addOnly={currentDialog === "add"}
    />
  );
  const footer = available && (
    <>
      <MachineControls
        machines={machines.machines}
        selected={remote?.machine}
        onAdd={() => setDialog("add")}
        onManage={() => setDialog("manage")}
        onSelect={(machine) => {
          if (!machine) return openLocal();
          selectMachine(machine);
        }}
      />
      {manager}
    </>
  );
  const toggleFold = (key: string) => {
    const next = new Set(folded);
    if (!next.delete(key)) next.add(key);
    setFolded(next);
    try {
      localStorage.setItem(foldKey, JSON.stringify([...next]));
    } catch {
      /* storage may be unavailable */
    }
  };
  const localScope = JSON.stringify([session, "local"]);
  const localGroup =
    available && machines.machines.length
      ? {
          folded: folded.has(localScope),
          connected: !!inventory?.sessions.find(
            (item) => item.name === source.session,
          )?.running,
          onFold: () => toggleFold(localScope),
          onCreate: remote ? undefined : localWorkspaces.onCreate,
        }
      : undefined;
  const groups =
    available && machines.machines.length
      ? [...machines.machines]
          .sort((left, right) => left.name.localeCompare(right.name))
          .map((machine) => {
            const target = { machine, session };
            const scope = remoteScope(target);
            const selected =
              remote && remoteScope(remote) === scope ? remote : undefined;
            const foldScope = JSON.stringify([
              session,
              machine.id,
              machine.session,
            ]);
            return (
              <RemoteMachineGroup
                key={scope}
                machine={machine}
                session={session}
                selected={selected}
                active={active}
                folded={folded.has(foldScope)}
                onFold={() => toggleFold(foldScope)}
                onOpen={(space) => openRemote({ ...target, space })}
                onCreate={() => {
                  if (selected) requestRemoteWorkspaceAction(scope, "newSpace");
                  else openRemote(target, false, true);
                }}
              />
            );
          })
      : undefined;
  const content =
    external || currentDialog === "manage"
      ? manager
      : remote && (
          <div className="flex h-full min-h-0 flex-col" aria-label="Herdr">
            <RemoteSidebar
              target={remote}
              workspaceGroups={groups}
              localGroup={localGroup}
              localWorkspaces={groups ? localWorkspaces : undefined}
              onManage={() => setDialog("manage")}
              picker={
                <HerdrSessionPicker
                  session={session}
                  inventory={inventory}
                  disabled={false}
                  onChange={(next) => {
                    source.setSession(next);
                    openLocal();
                  }}
                />
              }
              onOpen={(space, tab, pane) =>
                openRemote({ ...remote, space, tab, pane })
              }
            />
            {footer}
          </div>
        );
  return { content, footer, groups, localGroup };
}
