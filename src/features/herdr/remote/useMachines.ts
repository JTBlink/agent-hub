import { useEffect, useMemo, useReducer, useState } from "react";
import { getErrorMessage } from "../../../lib/error";
import { listMachines, type Machine } from "./api";

import { useMachinePins } from "./useMachinePins";

const names = new Intl.Collator(undefined, {
  numeric: true,
  sensitivity: "base",
});

export function useMachines(active: boolean, session: string) {
  const [revision, refresh] = useReducer((value: number) => value + 1, 0);
  const [data, setData] = useState<{
    session: string;
    machines: Machine[];
    error?: string;
  }>();
  useEffect(() => {
    if (!active) return;
    let closed = false;
    let timer: ReturnType<typeof setTimeout>;
    const load = async () => {
      try {
        if (document.visibilityState !== "hidden") {
          const machines = await listMachines(session);
          if (!closed) setData({ session, machines });
        }
      } catch (error) {
        if (!closed)
          setData((previous) => ({
            session,
            machines: previous?.session === session ? previous.machines : [],
            error: getErrorMessage(error, String(error)),
          }));
      } finally {
        if (!closed) timer = setTimeout(() => void load(), 4000);
      }
    };
    void load();
    return () => {
      closed = true;
      clearTimeout(timer);
    };
  }, [active, session, revision]);
  const current = data?.session === session ? data : undefined;
  const pins = useMachinePins(session, active);
  const machines = useMemo(
    () =>
      [...(current?.machines ?? [])].sort(
        (a, b) =>
          Number(pins.has(b)) - Number(pins.has(a)) ||
          names.compare(a.name, b.name),
      ),
    [current?.machines, pins],
  );
  return {
    machines,
    pins,
    error: current?.error,
    ready: !!current,
    refresh,
    accept: (machines: Machine[]) => setData({ session, machines }),
  };
}
