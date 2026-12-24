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

// Mounted groups (including folded machines) feed the shared Agent list.
const readers = new Map<string, number>();
const inactive = new Set<string>();
const inactiveLimit = 20;

function retainInactive(scope: string) {
  if (!snapshots.has(scope)) return;
  inactive.delete(scope);
  inactive.add(scope);
  if (inactive.size > inactiveLimit) {
    const oldest = inactive.values().next().value!;
    inactive.delete(oldest);
    snapshots.delete(oldest);
  }
}

function observe(scope: string, listener: () => void) {
  const unsubscribe = subscribe(listener);
  inactive.delete(scope);
  readers.set(scope, (readers.get(scope) ?? 0) + 1);
  return () => {
    unsubscribe();
    const remaining = readers.get(scope)! - 1;
    if (remaining) readers.set(scope, remaining);
    else {
      readers.delete(scope);
      retainInactive(scope);
    }
  };
}

export function useRemoteState(scope: string) {
  return useSyncExternalStore(
    useCallback((listener: () => void) => observe(scope, listener), [scope]),
    useCallback(() => snapshots.get(scope) ?? empty, [scope]),
  );
}

/** Reads any machine's layout and re-renders whenever one of them changes. */
export function useRemoteStates() {
  useSyncExternalStore(subscribe, () => version);
  return (scope: string) => snapshots.get(scope) ?? empty;
}

export function publishRemoteState(scope: string, next: Snapshot) {
  pending.delete(scope);
  if (next.error) next = { value: snapshots.get(scope)?.value, ...next };
  snapshots.set(scope, next);
  if (!readers.has(scope)) retainInactive(scope);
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

// A later read or a local edit supersedes both success and error responses.
const pending = new Map<string, symbol>();
export function beginRemoteRead(scope: string) {
  const token = Symbol();
  pending.set(scope, token);
  return (next?: Snapshot) => {
    if (pending.get(scope) !== token) return false;
    pending.delete(scope);
    if (next) publishRemoteState(scope, next);
    return true;
  };
}

/** The open workspace route owns polling for the machine it shows. */
export async function reloadRemoteState(
  scope: string,
  session: string,
  machine: MachineRef,
) {
  // Navigation may have changed while a pin or seen request was pending.
  if (workspaceActions.has(scope))
    return requestRemoteWorkspaceAction(scope, "refresh");
  const finish = beginRemoteRead(scope);
  try {
    finish({
      value: await remoteSnapshot(session, machine),
    });
  } catch {
    finish({ error: "unavailable" });
  }
}
