import { useCallback, useSyncExternalStore } from "react";
import type { RemoteSnapshot } from "./api";

type Snapshot = { value?: RemoteSnapshot; error?: string };
const empty: Snapshot = {};
const snapshots = new Map<string, Snapshot>();
const listeners = new Set<() => void>();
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

export function publishRemoteState(scope: string, next: Snapshot) {
  if (next.error) next = { value: snapshots.get(scope)?.value, ...next };
  snapshots.delete(scope);
  snapshots.set(scope, next);
  if (snapshots.size > 20) {
    const oldest = snapshots.keys().next().value;
    if (oldest) snapshots.delete(oldest);
  }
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
