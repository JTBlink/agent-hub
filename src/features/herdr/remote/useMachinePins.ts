import { useEffect, useMemo, useState } from "react";
import { getSettings, setSettings } from "../../../lib/settingsApi";
import type { MachineRef } from "./api";

const changed = "agent-hub:machine-pins-changed";
export const machinePinsKey = (session: string) =>
  `herdr_machine_pins:${session}`;

function identity(machine: MachineRef) {
  return JSON.stringify([machine.id, machine.session]);
}

function parse(value: string): Set<string> {
  const ids: unknown = JSON.parse(value);
  if (!Array.isArray(ids) || !ids.every((id) => typeof id === "string"))
    throw new Error("Invalid Herdr machine pins");
  return new Set(ids);
}

async function load(session: string) {
  const key = machinePinsKey(session);
  const stored = await getSettings(key);
  if (stored != null) return parse(stored);

  const legacyKey = `agent-hub:herdr-machine-pins:${session}`;
  let legacy: Set<string>;
  try {
    const value = localStorage.getItem(legacyKey);
    if (value === null) return new Set<string>();
    legacy = parse(value);
  } catch {
    return new Set<string>();
  }
  if (legacy.size) await setSettings(key, JSON.stringify([...legacy]));
  try {
    localStorage.removeItem(legacyKey);
  } catch {
    // The database takes precedence even if WebView storage is read-only.
  }
  return legacy;
}

// Serialize migration and edits from all mounted machine lists in this window.
let pending = Promise.resolve();
function update(session: string, edit?: (pins: Set<string>) => void) {
  const operation = pending.then(async () => {
    const pins = await load(session);
    if (edit) {
      const before = pins.size;
      edit(pins);
      if (pins.size !== before)
        await setSettings(machinePinsKey(session), JSON.stringify([...pins]));
    }
    window.dispatchEvent(
      new CustomEvent(changed, { detail: { session, pins } }),
    );
  });
  pending = operation.catch(() => {});
  return operation;
}

export function forgetMachinePin(session: string, machine: MachineRef) {
  return update(session, (pins) => pins.delete(identity(machine)));
}

type Snapshot = { session: string; pins: Set<string> };

export function useMachinePins(session: string, active: boolean) {
  const [snapshot, setSnapshot] = useState<Snapshot>();
  useEffect(() => {
    if (!active) return;
    const receive = (event: Event) => {
      const { detail } = event as CustomEvent<Snapshot>;
      if (detail.session === session) setSnapshot(detail);
    };
    const refresh = () => void update(session).catch(() => {});
    window.addEventListener(changed, receive);
    window.addEventListener("focus", refresh);
    refresh();
    return () => {
      window.removeEventListener(changed, receive);
      window.removeEventListener("focus", refresh);
    };
  }, [session, active]);
  return useMemo(
    () => ({
      hasPins: snapshot?.session === session && snapshot.pins.size > 0,
      has: (machine: MachineRef) =>
        snapshot?.session === session && snapshot.pins.has(identity(machine)),
      toggle(machine: MachineRef, desired?: boolean) {
        return update(session, (pins) => {
          const id = identity(machine);
          if (desired ?? !pins.has(id)) pins.add(id);
          else pins.delete(id);
        });
      },
    }),
    [session, snapshot],
  );
}
