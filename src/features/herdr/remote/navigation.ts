import type { MachineRef } from "./api";

export const remoteRoutePath = "/herdr/remote";
export const standaloneSpace = "standalone";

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
