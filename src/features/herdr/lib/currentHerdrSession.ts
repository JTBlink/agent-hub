import { useSyncExternalStore } from "react";

let current: string | undefined;
const listeners = new Set<() => void>();

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** Undefined unless the Herdr side panel shows a local session its inventory confirms. */
export function setCurrentHerdrSession(session: string | undefined) {
  if (session === current) return;
  current = session;
  for (const listener of listeners) listener();
}

export function useCurrentHerdrSession() {
  return useSyncExternalStore(subscribe, () => current);
}
