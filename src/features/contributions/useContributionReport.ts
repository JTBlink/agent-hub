import { listen } from "@tauri-apps/api/event";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  cancelContributionReport,
  getContributionReport,
} from "../../lib/tauri";
import type { TaskProvider } from "../../lib/taskBrowserApi";
import type { Report, Schedule } from "./report";

export function useContributionReport(provider: TaskProvider) {
  const [report, setReport] = useState<Report>();
  const [busy, setBusy] = useState(true);
  const [failed, setFailed] = useState(false);
  const activeRequest = useRef<{ id?: string }>({});
  const update = useCallback(
    async (schedule?: Schedule) => {
      const active = activeRequest.current;
      if (active.id) void cancelContributionReport(active.id).catch(() => {});
      const requestId = crypto.randomUUID();
      active.id = requestId;
      setBusy(true);
      setFailed(false);
      try {
        const result = await getContributionReport(
          provider,
          requestId,
          schedule,
        );
        if (active.id !== requestId || result.provider !== provider)
          return false;
        setReport(result);
        return true;
      } catch {
        if (active.id === requestId) setFailed(true);
        return false;
      } finally {
        if (active.id === requestId) {
          active.id = undefined;
          setBusy(false);
        }
      }
    },
    [provider],
  );
  useEffect(() => {
    const active = activeRequest.current;
    void update();
    const listener = listen<TaskProvider>(
      "contribution-report-updated",
      ({ payload }) => {
        if (payload === provider && !active.id) void update();
      },
    ).catch(() => undefined);
    return () => {
      if (active.id) void cancelContributionReport(active.id).catch(() => {});
      active.id = undefined;
      void listener.then((unlisten) => unlisten?.());
    };
  }, [provider, update]);
  return {
    report,
    busy,
    failed,
    update,
    refreshIdentity: () => {
      setReport(undefined);
      void update();
    },
  };
}
