import { useEffect, useState, type RefObject } from "react";
import type { FleetMachine } from "./api";

export type PanelKind = "hardware" | "processes";

const minimumDockWidth = 1248;

export function useProcessPanel(
  source: string,
  machines: FleetMachine[],
  container: RefObject<HTMLDivElement | null>,
) {
  const [docked, setDocked] = useState(false);
  const [target, setTarget] = useState<{
    source: string;
    id: string;
    kind: PanelKind;
    trigger: HTMLButtonElement;
  }>();
  const machine =
    target?.source === source
      ? machines.find((item) => item.id === target.id)
      : undefined;
  if (target && !machine) setTarget(undefined);
  useEffect(() => {
    const element = container.current;
    if (!element || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(([entry]) =>
      setDocked(entry.contentRect.width >= minimumDockWidth),
    );
    observer.observe(element);
    return () => observer.disconnect();
  }, [container]);
  function close() {
    setTarget(undefined);
    if (docked && target?.trigger.isConnected) target.trigger.focus();
  }
  function inspect(id: string, trigger: HTMLButtonElement, kind: PanelKind) {
    if (container.current)
      setDocked(container.current.clientWidth >= minimumDockWidth);
    if (target?.id === id && target.kind === kind) close();
    else setTarget({ source, id, trigger, kind });
  }
  return { machine, kind: target?.kind, docked, inspect, close };
}
