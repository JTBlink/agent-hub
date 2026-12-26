import { listen } from "@tauri-apps/api/event";
import { useCallback, useEffect, useRef, useState } from "react";
import { getErrorMessage } from "../../lib/error";
import { fleetMonitorSnapshot, type FleetSnapshot } from "./api";

export function useFleetSnapshot(
  session: string,
  fallbackError: string,
  mode: "live" | "cached" | "off" = "live",
) {
  const [snapshot, setSnapshot] = useState<FleetSnapshot>();
  const [error, setError] = useState<{ session: string; message: string }>();
  const [manual, setManual] = useState<{
    session: string;
    started: number | null;
  }>();
  const refreshRef = useRef<(force: boolean) => void>(() => {});
  const refresh = useCallback(() => refreshRef.current(true), []);
  const reload = useCallback(() => refreshRef.current(false), []);

  useEffect(() => {
    if (mode === "off") return;
    // Foreground reads select the background source and may upgrade remote Core.
    const foreground = mode === "live";
    let active = true;
    let generation = 0;
    let running = false;
    let queued: boolean | undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let cacheTimer: ReturnType<typeof setTimeout> | undefined;
    let delay = 10_000;

    const read = async () => {
      clearTimeout(timer);
      const force = queued ?? false;
      queued = undefined;
      running = true;
      const current = ++generation;
      if (force) {
        setManual({ session, started: Date.now() });
        cacheTimer = setTimeout(() => void readCached(current), 1000);
      }
      let retryForce = false;
      try {
        const next = await fleetMonitorSnapshot(session, foreground, force);
        delay =
          foreground && (next.refreshing || (!next.loaded && !next.error))
            ? 1_000
            : 10_000;
        retryForce = force && next.refreshing;
        if (active) {
          setSnapshot(next);
          setError(undefined);
        }
      } catch (cause) {
        delay = 10_000;
        if (active) {
          setSnapshot((previous) =>
            previous?.session === session && previous.refreshing
              ? { ...previous, refreshing: false }
              : previous,
          );
          setError({ session, message: getErrorMessage(cause, fallbackError) });
        }
      } finally {
        running = false;
        clearTimeout(cacheTimer);
        if (active && force && !retryForce && !queued) setManual(undefined);
        if (active) {
          const delayUntilNextRead = queued === undefined ? delay : 0;
          if (retryForce) queued = true;
          timer = setTimeout(read, delayUntilNextRead);
        }
      }
    };

    const request = (force: boolean) => {
      if (force) setManual({ session, started: null });
      queued = queued || force;
      if (!running) void read();
    };
    const readCached = async (current: number) => {
      const pending = () => active && running && generation === current;
      if (!pending()) return;
      try {
        const cached = await fleetMonitorSnapshot(session, false, false);
        if (pending()) {
          setSnapshot({ ...cached, refreshing: true });
        }
      } catch {
        // The foreground request owns error reporting.
      }
      if (pending()) {
        cacheTimer = setTimeout(() => void readCached(current), 1_000);
      }
    };
    if (foreground) refreshRef.current = request;
    const subscription = listen<number>("fleet-monitor-updated", () => {
      if (active) request(false);
    }).catch(() => undefined);
    void read();
    if (foreground) void readCached(generation);
    return () => {
      active = false;
      setManual(undefined);
      clearTimeout(timer);
      clearTimeout(cacheTimer);
      void subscription.then((unlisten) => unlisten?.());
      refreshRef.current = () => {};
    };
  }, [session, fallbackError, mode]);

  return {
    manual: manual?.session === session ? manual : undefined,
    snapshot: snapshot?.session === session ? snapshot : undefined,
    sources: snapshot?.sources,
    error: error?.session === session ? error.message : undefined,
    refresh,
    reload,
  };
}
