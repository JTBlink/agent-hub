import { useSyncExternalStore } from "react";
import {
  sameHerdrPane,
  type HerdrTarget,
} from "../integrations/herdr/contracts";

// Each desktop webview owns one terminal workspace and its sidebar.
let current: HerdrTarget | undefined;
const listeners = new Set<() => void>();

export function setActiveHerdrTerminal(target: HerdrTarget | undefined) {
  if (
    current === target ||
    (current &&
      target &&
      current.session === target.session &&
      current.workspace_id === target.workspace_id &&
      sameHerdrPane(current, target))
  )
    return;
  current = target;
  listeners.forEach((listener) => listener());
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function useActiveHerdrTerminal() {
  return useSyncExternalStore(subscribe, () => current);
}
