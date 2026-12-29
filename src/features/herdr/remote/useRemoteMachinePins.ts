import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import type { RemoteMachinePins } from "../../../integrations/herdr/contracts";
import { getErrorMessage } from "../../../lib/error";
import { uniqueRemoteMachines } from "./navigation";
import { useMachinePins } from "./useMachinePins";

type Inventory = Awaited<ReturnType<typeof uniqueRemoteMachines>>;

// Monitor snapshots omit the peer session required by Herdr pin identities.
export function useRemoteMachinePins(source: string): RemoteMachinePins {
  const { t } = useTranslation();
  const pins = useMachinePins(source, true);
  const writeInventory = useRef<{ source: string; machines: Inventory } | null>(
    null,
  );
  const [result, setResult] = useState<{
    source: string;
    pins: typeof pins;
    machines?: Inventory;
    error?: string;
  }>();
  useEffect(() => {
    // Reuse the inventory that validated this edit, even on the first pin.
    const lastWrite = writeInventory.current;
    writeInventory.current = null;
    if (!pins.hasPins) return;
    let active = true;
    const inventory =
      lastWrite?.source === source
        ? Promise.resolve(lastWrite.machines)
        : uniqueRemoteMachines(source);
    void inventory.then(
      (machines) => {
        if (active) setResult({ source, pins, machines });
      },
      (cause) => {
        if (active)
          setResult((last) => ({
            source,
            pins,
            machines: last?.source === source ? last.machines : undefined,
            error: getErrorMessage(cause, t("common.error")),
          }));
      },
    );
    return () => {
      active = false;
    };
  }, [source, pins, t]);
  const current =
    pins.hasPins && result?.source === source ? result : undefined;
  const ids = new Set<string>();
  // A failed refresh can reuse known identities, never an old pin selection.
  if (current?.machines) {
    for (const [id, machine] of current.machines) {
      if (machine && pins.has(machine)) ids.add(id);
    }
  }
  return {
    ids,
    loading: pins.hasPins && current?.pins !== pins,
    error: current?.error,
    async toggle(id: string) {
      const machines = await uniqueRemoteMachines(source);
      const machine = machines.get(id);
      if (!machine) throw new Error(t("applications.machineUnavailable"));
      writeInventory.current = { source, machines };
      try {
        await pins.toggle(machine, !ids.has(id));
      } catch (error) {
        writeInventory.current = null;
        throw error;
      }
    },
  };
}
