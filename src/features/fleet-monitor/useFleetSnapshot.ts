import { listen } from "@tauri-apps/api/event";
import { useCallback, useEffect, useRef, useState } from "react";
import { getErrorMessage } from "../../lib/error";
import { fleetMonitorSnapshot, type FleetSnapshot } from "./api";

export function useFleetSnapshot(session: string, fallbackError: string) {
  const [snapshot, setSnapshot] = useState<FleetSnapshot>();
  const [error, setError] = useState<{ session: string; message: string }>();
  const refreshRef = useRef<(force: boolean) => void>(() => {});
  const refresh = useCallback(() => refreshRef.current(true), []);
  const reload = useCallback(() => refreshRef.current(false), []);

  useEffect(() => {
    let active = true;
    let running = false;
    let queued: boolean | undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let delay = 10_000;

    const read = async () => {
      clearTimeout(timer);
      const force = queued ?? false;
      queued = undefined;
      running = true;
      let retryForce = false;
      try {
        const next = await fleetMonitorSnapshot(session, true, force);
        delay =
          next.refreshing || (!next.loaded && !next.error) ? 1_000 : 10_000;
        retryForce = force && next.refreshing;
        if (active) {
          setSnapshot(next);
          setError(undefined);
        }
      } catch (cause) {
        delay = 10_000;
        if (active)
          setError({ session, message: getErrorMessage(cause, fallbackError) });
      } finally {
        running = false;
        if (active) {
          const delayUntilNextRead = queued === undefined ? delay : 0;
          if (retryForce) queued = true;
          timer = setTimeout(read, delayUntilNextRead);
        }
      }
    };

    const request = (force: boolean) => {
      queued = queued || force;
      if (!running) void read();
    };
    refreshRef.current = request;
    const subscription = listen<number>("fleet-monitor-updated", () => {
      if (active) request(false);
    }).catch(() => undefined);
    void read();
    return () => {
      active = false;
      clearTimeout(timer);
      void subscription.then((unlisten) => unlisten?.());
      refreshRef.current = () => {};
    };
  }, [session, fallbackError]);

  return {
    snapshot: snapshot?.session === session ? snapshot : undefined,
    sources: snapshot?.sources,
    error: error?.session === session ? error.message : undefined,
    refresh,
    reload,
  };
}
