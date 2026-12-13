import { listen } from "@tauri-apps/api/event";
import { useCallback, useEffect, useRef, useState } from "react";
import type { TaskProvider } from "../../lib/taskBrowserApi";
import {
  cancelContributionReport,
  getContributionReport,
  type ContributionProgress,
  type RepositoryProgress,
} from "./api";
import type { Report } from "./report";

/** Live state of one sync request; `finished` accumulates per host in completion order. */
export type ContributionSync = {
  progress?: ContributionProgress;
  finished: RepositoryProgress[];
  startedAt: number;
  scanStartedAt?: number;
};

function advance(
  sync: ContributionSync,
  next: ContributionProgress,
): ContributionSync {
  if (next.stage !== "scanning") {
    const sameHost =
      next.stage === "finalizing" &&
      sync.progress?.stage === "scanning" &&
      sync.progress.host === next.host;
    return sameHost
      ? { ...sync, progress: next }
      : { ...sync, progress: next, finished: [], scanStartedAt: undefined };
  }
  const continuing =
    sync.progress?.stage === "scanning" && sync.progress.host === next.host;
  return {
    ...sync,
    progress: next,
    finished: continuing
      ? [...sync.finished, ...next.finished]
      : [...next.finished],
    scanStartedAt: continuing ? sync.scanStartedAt : Date.now(),
  };
}

export function useContributionReport(provider: TaskProvider) {
  const [report, setReport] = useState<Report>();
  const [busy, setBusy] = useState(true);
  const [failed, setFailed] = useState(false);
  const [sync, setSync] = useState<ContributionSync>(() => ({
    finished: [],
    startedAt: Date.now(),
  }));
  // A sync the user started stays in view until it ends; background syncs do not.
  const [watching, setWatching] = useState(false);
  const activeRequest = useRef<{ id?: string }>({});
  const update = useCallback(async () => {
    const active = activeRequest.current;
    if (active.id) void cancelContributionReport(active.id).catch(() => {});
    const requestId = crypto.randomUUID();
    active.id = requestId;
    setBusy(true);
    setFailed(false);
    setSync({ finished: [], startedAt: Date.now() });
    try {
      const result = await getContributionReport(
        provider,
        requestId,
        (next) => {
          if (active.id === requestId) setSync((sync) => advance(sync, next));
        },
      );
      if (active.id === requestId && result.provider === provider)
        setReport(result);
    } catch {
      if (active.id === requestId) setFailed(true);
    } finally {
      if (active.id === requestId) {
        active.id = undefined;
        setBusy(false);
        setWatching(false);
      }
    }
  }, [provider]);
  useEffect(() => {
    const active = activeRequest.current;
    let disposed = false;
    void update();
    const listener = listen<TaskProvider>(
      "contribution-report-updated",
      ({ payload }) => {
        if (!disposed && payload === provider && !active.id) void update();
      },
    ).catch(() => undefined);
    return () => {
      disposed = true;
      if (active.id) void cancelContributionReport(active.id).catch(() => {});
      active.id = undefined;
      void listener.then((unlisten) => unlisten?.());
    };
  }, [provider, update]);
  return {
    report,
    busy,
    failed,
    sync,
    watching,
    update,
    /** Refresh on the user's request, keeping the sync view in front until it ends. */
    refresh: () => {
      setWatching(true);
      void update();
    },
    refreshIdentity: () => {
      setReport(undefined);
      void update();
    },
  };
}
