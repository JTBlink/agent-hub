import { listMachines, type Machine, type MachineRef } from "./api";

export const remoteRoutePath = "/herdr/remote";
export const standaloneSpace = "standalone";

export const isRemoteSpaceVisible = (id: string, showStandalone: boolean) =>
  showStandalone || id !== standaloneSpace;

/** Terminals outside the shared layout, such as background jobs, stay hidden by default. */
export const visibleRemoteSpaces = <T extends { id: string }>(
  spaces: readonly T[],
  showStandalone: boolean,
) => spaces.filter(({ id }) => isRemoteSpaceVisible(id, showStandalone));

export interface RemoteLocation {
  session: string;
  machine: MachineRef;
  space?: string;
  tab?: string;
  pane?: string;
}

export function remoteLocation(
  pathname: string,
  search: string,
): RemoteLocation | null {
  const match = /^\/herdr\/remote\/([^/]+)\/([^/]+)$/.exec(pathname);
  if (!match) return null;
  const params = new URLSearchParams(search);
  const name = params.get("machine");
  if (!name) return null;
  try {
    return {
      session: decodeURIComponent(match[1]),
      machine: {
        id: decodeURIComponent(match[2]),
        name,
        session: params.get("session"),
      },
      space: params.get("space") ?? undefined,
      tab: params.get("tab") ?? undefined,
      pane: params.get("pane") ?? undefined,
    };
  } catch {
    return null;
  }
}

export function remoteUrl(target: RemoteLocation) {
  const params = new URLSearchParams({ machine: target.machine.name });
  if (target.machine.session) params.set("session", target.machine.session);
  if (target.space) params.set("space", target.space);
  if (target.tab) params.set("tab", target.tab);
  if (target.pane) params.set("pane", target.pane);
  return `${remoteRoutePath}/${encodeURIComponent(target.session)}/${encodeURIComponent(target.machine.id)}?${params}`;
}

export const remoteScope = ({ session, machine }: RemoteLocation) =>
  JSON.stringify([session, machine.id, machine.session, machine.name]);

export function remoteMachineId(id: string) {
  return `remote:${id}`;
}

const lookups = new Map<string, ReturnType<typeof listMachines>>();

/** A route ID cannot distinguish multiple peer sessions. */
export async function uniqueRemoteMachines(source: string) {
  let inventory = lookups.get(source);
  if (!inventory) {
    inventory = listMachines(source).finally(() => lookups.delete(source));
    lookups.set(source, inventory);
  }
  const unique = new Map<string, Machine | undefined>();
  for (const machine of await inventory) {
    const id = remoteMachineId(machine.id);
    unique.set(id, unique.has(id) ? undefined : machine);
  }
  return unique;
}

export async function resolveRemoteMachine(source: string, id: string) {
  return (await uniqueRemoteMachines(source)).get(id);
}

/** Monitoring carries a Core-scoped id, but terminal routes also require the peer's own session. */
export async function resolveRemoteMachineUrl(source: string, id: string) {
  const machine = await resolveRemoteMachine(source, id);
  if (machine?.state !== "connected") return undefined;
  return remoteUrl({ session: source, machine });
}
