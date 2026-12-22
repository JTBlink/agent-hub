import { useEffect, useState } from "react";
import { manageMachine, type MachineRef } from "./api";

export type MachineUpdate =
  | { state: "updating" }
  | { state: "done" }
  | { state: "failed"; error: unknown };

// A Core update outlives the dialog. Keep only active requests between openings.
const pending = new Map<string, MachineUpdate>();
const listeners = new Set<
  (session: string, key: string, update: MachineUpdate) => void
>();

function keyFor(session: string, machine: MachineRef) {
  return JSON.stringify([session, machine.id, machine.session]);
}

function publish(session: string, key: string, update: MachineUpdate) {
  if (update.state === "updating") pending.set(key, update);
  else pending.delete(key);
  listeners.forEach((listener) => listener(session, key, update));
}

export function useMachineUpdateNotification(
  session: string,
  notify?: () => void,
) {
  useEffect(() => {
    if (!notify) return;
    function receive(source: string, _key: string, update: MachineUpdate) {
      if (session === source && update.state === "done") notify?.();
    }
    listeners.add(receive);
    return () => {
      listeners.delete(receive);
    };
  }, [session, notify]);
}

export function useMachineUpdates(session: string, refresh: () => void) {
  const [updates, setUpdates] = useState(() => new Map(pending));
  useEffect(() => {
    function receive(source: string, key: string, update: MachineUpdate) {
      if (session !== source) return;
      setUpdates((previous) => new Map(previous).set(key, update));
      // Re-read the current inventory instead of replacing concurrent changes
      // with the list returned by a potentially long-running update.
      if (update.state !== "updating") refresh();
    }
    listeners.add(receive);
    return () => {
      listeners.delete(receive);
    };
  }, [session, refresh]);

  async function start(machine: MachineRef) {
    const key = keyFor(session, machine);
    if (pending.has(key)) return;
    publish(session, key, { state: "updating" });
    try {
      await manageMachine(session, { action: "update", machine });
      publish(session, key, { state: "done" });
    } catch (error) {
      publish(session, key, { state: "failed", error });
    }
  }

  return {
    start,
    get: (machine: MachineRef) => updates.get(keyFor(session, machine)),
  };
}
