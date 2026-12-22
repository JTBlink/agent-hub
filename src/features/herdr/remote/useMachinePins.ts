import { useMemo, useSyncExternalStore } from "react";
import type { MachineRef } from "./api";

const changed = "agent-hub:machine-pins-changed";

function subscribe(listener: () => void) {
  window.addEventListener(changed, listener);
  window.addEventListener("storage", listener);
  return () => {
    window.removeEventListener(changed, listener);
    window.removeEventListener("storage", listener);
  };
}

function read(key: string) {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function parse(value: string | null): Set<string> {
  try {
    const ids: unknown = JSON.parse(value ?? "[]");
    return new Set(
      Array.isArray(ids) ? ids.filter((id) => typeof id === "string") : [],
    );
  } catch {
    return new Set();
  }
}

function identity(machine: MachineRef) {
  return JSON.stringify([machine.id, machine.session]);
}

const storageKey = (session: string) =>
  `agent-hub:herdr-machine-pins:${session}`;

function save(key: string, pins: Set<string>) {
  if (pins.size) localStorage.setItem(key, JSON.stringify([...pins]));
  else localStorage.removeItem(key);
  window.dispatchEvent(new Event(changed));
}

export function forgetMachinePin(session: string, machine: MachineRef) {
  const key = storageKey(session);
  const next = parse(read(key));
  if (next.delete(identity(machine))) save(key, next);
}

export function useMachinePins(session: string) {
  const key = storageKey(session);
  const value = useSyncExternalStore(subscribe, () => read(key));
  return useMemo(() => {
    const pins = parse(value);
    return {
      has: (machine: MachineRef) => pins.has(identity(machine)),
      toggle(machine: MachineRef) {
        const next = parse(read(key));
        const id = identity(machine);
        if (!next.delete(id)) next.add(id);
        save(key, next);
      },
    };
  }, [key, value]);
}
