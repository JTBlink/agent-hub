import { startTransition, useEffect, useState } from "react";
import {
  sameHerdrPane,
  type HerdrTarget,
} from "../integrations/herdr/contracts";

// Each desktop webview owns one terminal workspace and its sidebar.
let current: HerdrTarget | undefined;
const listeners = new Set<(target: HerdrTarget | undefined) => void>();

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
  listeners.forEach((listener) => listener(target));
}

/** Hear at once which terminal is on screen, now and on every change. */
export function watchActiveHerdrTerminal(
  listener: (target: HerdrTarget | undefined) => void,
) {
  listeners.add(listener);
  listener(current);
  return () => {
    listeners.delete(listener);
  };
}

/**
 * The sidebar follows the terminal on screen at low priority: its whole list
 * re-renders on a change, and a tab switch must not wait for that. Code that
 * acts on the terminal on screen watches it instead of reading this value.
 */
export function useActiveHerdrTerminal() {
  const [target, setTarget] = useState(current);
  useEffect(
    () =>
      watchActiveHerdrTerminal((next) =>
        startTransition(() => setTarget(next)),
      ),
    [],
  );
  return target;
}
