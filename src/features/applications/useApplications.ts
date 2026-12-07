import { useCallback, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { getErrorMessage } from "../../lib/error";
import { machineReady } from "./catalogView";
import {
  execute,
  readHistory,
  readOverview,
  saveCatalog,
  setupBuildTools,
  type BuildToolsRequest,
  type Batch,
  type Change,
  type Machine,
  type Mode,
  type Overview,
} from "./api";

const active = (batches: Batch[]) =>
  batches[0]?.records.some(
    (record) => record.status === "running" || record.status === "pending",
  ) ?? false;

function applyVerifiedRecords(
  overview: Overview | undefined,
  batch: Batch,
  session: string,
) {
  if (!overview) return overview;
  return {
    ...overview,
    machines: overview.machines.map((machine) => {
      if (!machine.target.local && batch.session !== session) return machine;
      const versions = batch.records.flatMap(({ change, installed, status }) =>
        status === "success" &&
        installed &&
        change.target_id === machine.target.id
          ? [[change.app_id, installed] as const]
          : [],
      );
      return versions.length
        ? {
            ...machine,
            installed: {
              ...machine.installed,
              ...Object.fromEntries(versions),
            },
          }
        : machine;
    }),
  };
}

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

export function useApplications(initialSource = "default") {
  const { t } = useTranslation();
  const [session, setSession] = useState(initialSource);
  const [overview, setOverview] = useState<Overview>();
  const [inventoryComplete, setInventoryComplete] = useState(false);
  const [checkedAt, setCheckedAt] = useState<Date>();
  const [history, setHistory] = useState<Batch[]>([]);
  const [loading, setLoading] = useState(true);
  const [requested, setRequested] = useState(false);
  const [error, setError] = useState("");
  const [inventoryTimedOut, setInventoryTimedOut] = useState(false);
  const [checkingTargets, setCheckingTargets] = useState<
    ReadonlyMap<string, number>
  >(() => new Map());
  const [targetCheckedAt, setTargetCheckedAt] = useState<
    ReadonlyMap<string, Date>
  >(() => new Map());
  const generation = useRef(0);
  const scanDeadline = useRef<number | undefined>(undefined);
  const verifiedDuringScan = useRef(new Map<string, Batch>());
  const checkedDuringScan = useRef(new Map<string, Machine>());
  const busy = requested || active(history);

  const refresh = useCallback(
    async (checkUpdates = false) => {
      const id = ++generation.current;
      verifiedDuringScan.current.clear();
      checkedDuringScan.current.clear();
      setCheckingTargets(new Map());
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
      window.clearTimeout(scanDeadline.current);
      const deadline = window.setTimeout(
        () => {
          if (id !== generation.current) return;
          setInventoryTimedOut(true);
          setLoading(false);
        },
        checkUpdates ? UPDATES_TIMEOUT : INVENTORY_TIMEOUT,
      );
      scanDeadline.current = deadline;
      try {
        const data = await readOverview(session, checkUpdates, (event) => {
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
            return [...verifiedDuringScan.current.values()].reduce<
              Overview | undefined
            >(
              (snapshot, batch) =>
                applyVerifiedRecords(snapshot, batch, session),
              { ...current, machines },
            );
          });
        });
        if (id === generation.current) {
          setOverview(
            [...verifiedDuringScan.current.values()].reduce<
              Overview | undefined
            >(
              (snapshot, batch) =>
                applyVerifiedRecords(snapshot, batch, session),
              {
                ...data,
                machines: data.machines.map(
                  (machine) =>
                    checkedDuringScan.current.get(machine.target.id) ?? machine,
                ),
              },
            ),
          );
          setInventoryTimedOut(false);
          setInventoryComplete(true);
          if (checkUpdates) setCheckedAt(new Date());
        }
      } catch (cause) {
        if (id === generation.current) {
          setInventoryTimedOut(false);
          setError(getErrorMessage(cause, String(cause)));
        }
      } finally {
        acceptProgress = false;
        window.clearTimeout(deadline);
        if (id === generation.current) setLoading(false);
      }
    },
    [session],
  );

  useEffect(() => {
    void refresh();
    return () => {
      generation.current += 1;
      window.clearTimeout(scanDeadline.current);
    };
  }, [refresh]);

  const observedBatchId = active(history) ? history[0]?.id : undefined;
  useEffect(() => {
    if (!busy) return;
    let cancelled = false;
    const timer = window.setInterval(() => {
      void readHistory()
        .then((records) => {
          if (cancelled) return;
          setHistory(records);
          const observed = records.find(
            (batch) => batch.id === observedBatchId,
          );
          if (observed) {
            verifiedDuringScan.current.set(observed.id, observed);
            setOverview((current) =>
              applyVerifiedRecords(current, observed, session),
            );
          }
        })
        .catch(() => {});
    }, 1000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [busy, observedBatchId, session]);

  async function submit(start: () => Promise<Batch>) {
    if (busy) return;
    setRequested(true);
    setError("");
    try {
      const finished = await start();
      verifiedDuringScan.current.set(finished.id, finished);
      setHistory((current) => [
        finished,
        ...current.filter((batch) => batch.id !== finished.id),
      ]);
      setOverview((current) =>
        applyVerifiedRecords(current, finished, session),
      );
    } catch (cause) {
      setError(getErrorMessage(cause, String(cause)));
    } finally {
      setRequested(false);
    }
  }

  function run(changes: Change[], mode: Mode, targetSession = session) {
    if (
      !changes.length ||
      !changes.every(
        ({ target_id }) =>
          !checkingTargets.has(target_id) &&
          overview?.machines.some(
            (machine) =>
              machine.target.id === target_id && machineReady(machine),
          ),
      )
    )
      return;
    return submit(() => execute(targetSession, changes, mode));
  }

  function runBuildTools(request: BuildToolsRequest) {
    return submit(() => setupBuildTools(session, request));
  }

  async function checkMachine(targetId: string) {
    if (busy || checkingTargets.has(targetId)) return;
    const id = generation.current;
    setCheckingTargets((current) => new Map(current).set(targetId, id));
    setError("");
    try {
      const result = await readWithDeadline(
        readOverview(session, true, undefined, targetId),
        UPDATES_TIMEOUT,
      );
      if (generation.current !== id) return;
      const checked = result.machines.find(
        ({ target }) => target.id === targetId,
      );
      if (!checked) return;
      checkedDuringScan.current.set(targetId, checked);
      setOverview(
        (current) =>
          current && {
            ...current,
            machines: current.machines.map((machine) =>
              machine.target.id === targetId ? checked : machine,
            ),
          },
      );
      setTargetCheckedAt((current) =>
        new Map(current).set(targetId, new Date()),
      );
    } catch (cause) {
      if (generation.current === id) {
        setError(
          cause instanceof LoadTimeout
            ? t("applications.inventoryTimeout")
            : getErrorMessage(cause, String(cause)),
        );
      }
    } finally {
      setCheckingTargets((current) => {
        if (current.get(targetId) !== id) return current;
        const next = new Map(current);
        next.delete(targetId);
        return next;
      });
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
      if (next === session) return;
      generation.current += 1;
      setOverview(
        (current) =>
          current && {
            ...current,
            machines: current.machines.filter(({ target }) => target.local),
            remote_error: null,
          },
      );
      setInventoryComplete(false);
      setCheckedAt(undefined);
      setTargetCheckedAt(new Map());
      setError("");
      setInventoryTimedOut(false);
      setLoading(true);
      setSession(next);
    },
    overview:
      overview && checkingTargets.size
        ? {
            ...overview,
            machines: overview.machines.map((machine) =>
              checkingTargets.has(machine.target.id)
                ? { ...machine, checking_versions: true }
                : machine,
            ),
          }
        : overview,
    history,
    loading,
    inventoryComplete,
    checkedAt,
    targetCheckedAt,
    inventoryTimedOut,
    busy,
    error,
    refresh,
    checkMachine,
    run,
    runBuildTools,
    configure,
  };
}
