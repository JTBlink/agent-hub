import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { useCallback, useEffect, useRef, useState } from "react";
import type { TaskProvider } from "../../lib/taskBrowserApi";
import type { Report, Schedule } from "./report";

export function useContributionReport(provider: TaskProvider) {
  const [report, setReport] = useState<Report>();
  const [busy, setBusy] = useState(true);
  const [failed, setFailed] = useState(false);
  const sequence = useRef({ current: 0 });
  const update = useCallback(
    async (refresh = false, schedule?: Schedule) => {
      const request = ++sequence.current.current;
      setBusy(true);
      setFailed(false);
      try {
        const result = await invoke<Report>("contribution_report", {
          provider,
          refresh,
          schedule,
        });
        if (
          request === sequence.current.current &&
          result.provider === provider
        )
          setReport(result);
      } catch {
        if (request === sequence.current.current) setFailed(true);
      } finally {
        if (request === sequence.current.current) setBusy(false);
      }
    },
    [provider],
  );
  useEffect(() => {
    const requestSequence = sequence.current;
    void update();
    const listener = listen<TaskProvider>(
      "contribution-report-updated",
      ({ payload }) => {
        if (payload === provider) void update();
      },
    ).catch(() => undefined);
    return () => {
      requestSequence.current++;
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
      void update(true);
    },
  };
}
