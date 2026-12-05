import { useCallback, useEffect, useRef, useState } from "react";
import { getErrorMessage } from "../../lib/error";
import {
  execute,
  readHistory,
  readOverview,
  saveCatalog,
  type Batch,
  type Change,
  type Mode,
  type Overview,
} from "./api";

const active = (batches: Batch[]) =>
  batches[0]?.records.some(
    (record) => record.status === "running" || record.status === "pending",
  ) ?? false;

const INVENTORY_TIMEOUT = 45_000;
const UPDATES_TIMEOUT = 120_000;
const HISTORY_TIMEOUT = 15_000;

class LoadTimeout extends Error {}

async function readWithDeadline<T>(
  request: Promise<T>,
  milliseconds: number,
): Promise<T> {
  let timer: number | undefined;
  try {
    return await Promise.race([
      request,
      new Promise<never>((_, reject) => {
        timer = window.setTimeout(
          () => reject(new LoadTimeout()),
          milliseconds,
        );
      }),
    ]);
  } finally {
    window.clearTimeout(timer);
  }
}

export function useApplications() {
  const [session, setSession] = useState("default");
  const [overview, setOverview] = useState<Overview>();
  const [inventoryComplete, setInventoryComplete] = useState(false);
  const [checkedAt, setCheckedAt] = useState<Date>();
  const [history, setHistory] = useState<Batch[]>([]);
  const [loading, setLoading] = useState(true);
  const [requested, setRequested] = useState(false);
  const [error, setError] = useState("");
  const [inventoryTimedOut, setInventoryTimedOut] = useState(false);
  const generation = useRef(0);
  const busy = requested || active(history);

  const refresh = useCallback(
    async (checkUpdates = false) => {
      const id = ++generation.current;
      setLoading(true);
      setInventoryComplete(false);
      setError("");
      setInventoryTimedOut(false);
      void readWithDeadline(readHistory(), HISTORY_TIMEOUT)
        .then((records) => {
          if (id === generation.current) setHistory(records);
        })
        .catch(() => {});
      let acceptProgress = true;
      try {
        const data = await readWithDeadline(
          readOverview(session, checkUpdates, (event) => {
            if (!acceptProgress || id !== generation.current) return;
            setOverview((current) => {
              if (event.stage === "catalog") {
                return current
                  ? {
                      ...current,
                      catalog: event.overview.catalog,
                      sessions: event.overview.sessions,
                    }
                  : event.overview;
              }
              if (!current) return current;
              const match = current.machines.findIndex(
                ({ target }) => target.id === event.machine.target.id,
              );
              const machines =
                match < 0
                  ? [...current.machines, event.machine]
                  : current.machines.map((machine, index) =>
                      index === match ? event.machine : machine,
                    );
              return { ...current, machines };
            });
          }),
          checkUpdates ? UPDATES_TIMEOUT : INVENTORY_TIMEOUT,
        );
        if (id === generation.current) {
          setOverview(data);
          setInventoryComplete(true);
          if (checkUpdates) setCheckedAt(new Date());
        }
      } catch (cause) {
        if (id === generation.current) {
          setOverview(
            (current) =>
              current && {
                ...current,
                machines: current.machines.filter(
                  (machine) => !machine.checking_versions,
                ),
              },
          );
          if (cause instanceof LoadTimeout) setInventoryTimedOut(true);
          else setError(getErrorMessage(cause, String(cause)));
        }
      } finally {
        acceptProgress = false;
        if (id === generation.current) setLoading(false);
      }
    },
    [session],
  );

  useEffect(() => {
    void refresh();
    return () => {
      generation.current += 1;
    };
  }, [refresh]);

  useEffect(() => {
    if (!busy) return;
    let cancelled = false;
    const timer = window.setInterval(() => {
      void readHistory()
        .then((records) => {
          if (cancelled) return;
          setHistory(records);
          if (!requested && records.length && !active(records)) void refresh();
        })
        .catch(() => {});
    }, 1000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [busy, refresh, requested]);

  async function run(changes: Change[], mode: Mode, targetSession = session) {
    if (!inventoryComplete || loading || busy || !changes.length) return;
    setRequested(true);
    setError("");
    try {
      const finished = await execute(targetSession, changes, mode);
      setHistory((current) => [
        finished,
        ...current.filter((batch) => batch.id !== finished.id),
      ]);
      await refresh();
    } catch (cause) {
      setError(getErrorMessage(cause, String(cause)));
    } finally {
      setRequested(false);
    }
  }

  async function configure(text: string | null) {
    setError("");
    try {
      await saveCatalog(text);
      await refresh();
      return true;
    } catch (cause) {
      setError(getErrorMessage(cause, String(cause)));
      return false;
    }
  }

  return {
    session,
    switchSession: (next: string) => {
      setOverview(undefined);
      setInventoryComplete(false);
      setCheckedAt(undefined);
      setLoading(true);
      setSession(next);
    },
    overview,
    history,
    loading,
    inventoryComplete,
    checkedAt,
    inventoryTimedOut,
    busy,
    error,
    refresh,
    run,
    configure,
  };
}
