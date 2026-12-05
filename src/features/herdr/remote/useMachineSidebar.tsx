import { useLayoutEffect, useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import type { useHerdrSnapshot } from "../hooks/useHerdrSnapshot";
import { HerdrSessionPicker } from "../components/HerdrSessionPicker";
import { MachineControls } from "./MachineControls";
import { MachineManager } from "./MachineManager";
import { RemoteSidebar } from "./RemoteSidebar";
import { useMachines } from "./useMachines";
import type { Machine } from "./api";
import {
  remoteLocation,
  remoteScope,
  remoteUrl,
  type RemoteLocation,
} from "./navigation";

export function useMachineSidebar(
  active: boolean,
  remote: RemoteLocation | null,
  source: ReturnType<typeof useHerdrSnapshot>,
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
  const openRemote = (target: RemoteLocation, replace = false) => {
    void navigate(remoteUrl(target), {
      replace,
      state: { preserveSidebar: true },
    });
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
      error={machines.error}
      onChange={update}
      onBack={() => setDialog(undefined)}
      refresh={machines.refresh}
      addOnly={dialog === "add"}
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
          const target = { session, machine };
          openRemote(remotePlaces.current.get(remoteScope(target)) ?? target);
        }}
      />
      {manager}
    </>
  );
  const content =
    dialog === "manage"
      ? manager
      : remote && (
          <div className="flex h-full min-h-0 flex-col" aria-label="Herdr">
            <RemoteSidebar
              target={remote}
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
  return { content, footer };
}
