import { useCallback, useSyncExternalStore } from "react";
import { remoteSnapshot, type MachineRef, type RemoteSnapshot } from "./api";

type Snapshot = { value?: RemoteSnapshot; error?: string };
const empty: Snapshot = {};
const snapshots = new Map<string, Snapshot>();
const listeners = new Set<() => void>();
let version = 0;
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

export function useRemoteState(scope: string) {
  return useSyncExternalStore(
    subscribe,
    useCallback(() => snapshots.get(scope) ?? empty, [scope]),
  );
}

/** Reads any machine's layout and re-renders whenever one of them changes. */
export function useRemoteStates() {
  useSyncExternalStore(subscribe, () => version);
  return (scope: string) => snapshots.get(scope) ?? empty;
}

export function publishRemoteState(scope: string, next: Snapshot) {
  if (next.error) next = { value: snapshots.get(scope)?.value, ...next };
  snapshots.delete(scope);
  snapshots.set(scope, next);
  if (snapshots.size > 20) {
    const oldest = snapshots.keys().next().value;
    if (oldest) snapshots.delete(oldest);
  }
  version++;
  listeners.forEach((listener) => listener());
}

type WorkspaceAction = "refresh" | "newSpace";
const workspaceActions = new Map<string, (action: WorkspaceAction) => void>();

export function subscribeRemoteWorkspaceActions(
  scope: string,
  listener: (action: WorkspaceAction) => void,
) {
  workspaceActions.set(scope, listener);
  return () => {
    if (workspaceActions.get(scope) === listener)
      workspaceActions.delete(scope);
  };
}

export function requestRemoteWorkspaceAction(
  scope: string,
  action: WorkspaceAction,
) {
  workspaceActions.get(scope)?.(action);
}

/** The open workspace route owns polling for the machine it shows. */
export async function reloadRemoteState(
  scope: string,
  session: string,
  machine: MachineRef,
  routed: boolean,
) {
  if (routed) return requestRemoteWorkspaceAction(scope, "refresh");
  try {
    publishRemoteState(scope, {
      value: await remoteSnapshot(session, machine),
    });
  } catch {
    publishRemoteState(scope, { error: "unavailable" });
  }
}
