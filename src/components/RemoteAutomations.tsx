import { invoke } from "@tauri-apps/api/core";
import { useCallback, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  CalendarCheck,
  Pause,
  Play,
  ScrollText,
  RefreshCw,
} from "lucide-react";
import type { AutomationTask, AutomationRunOutput } from "../lib/tauri";
import { automationTime } from "../lib/automation";
import { remoteAutomationSchedule } from "../lib/remoteAutomationSchedule";
import { getErrorMessage } from "../lib/error";
import { AutomationStatusBadge } from "./AutomationStatusBadge";

interface Target {
  source: string;
  target: string;
  name: string;
}
type Summary = Pick<
  AutomationTask,
  | "name"
  | "id"
  | "status"
  | "revision"
  | "schedule"
  | "next_run"
  | "last_run"
  | "last_result"
  | "can_run"
> & { enabled: boolean | null; can_toggle: boolean };
type Report = {
  tasks: Summary[];
  issues: { source: string; message: string }[];
};
type Action = "run" | "pause" | "resume" | "logs";

export function RemoteAutomations({ source, target, name }: Target) {
  const { t, i18n } = useTranslation();
  const [report, show] = useState<Report>();
  const [query, search] = useState("");
  const [busy, setBusy] = useState(true);
  const [error, fail] = useState("");
  const [notice, notify] = useState("");
  const [logs, display] = useState<{
    name: string;
    output: AutomationRunOutput;
  }>();
  const sequence = useRef<symbol | undefined>(undefined);
  const pending = useRef(false);
  const request = useCallback(
    <T,>(request: object) =>
      invoke<T>("herdr_remote_automation", {
        source,
        target,
        request,
      }),
    [source, target],
  );
  const refresh = useCallback(async () => {
    const token = Symbol();
    sequence.current = token;
    setBusy(true);
    fail("");
    try {
      const result = await request<Report>({ kind: "list" });
      if (sequence.current === token) show(result);
    } catch (cause) {
      if (sequence.current === token) {
        show(undefined);
        fail(
          t("automation.remoteReadFailed") +
            " " +
            getErrorMessage(cause, t("common.error")),
        );
      }
    } finally {
      if (sequence.current === token) setBusy(false);
    }
  }, [request, t]);
  useEffect(() => {
    void refresh();
    return () => {
      sequence.current = undefined;
    };
  }, [refresh]);
  async function act(task: Summary, kind: Action) {
    if (pending.current || busy) return;
    pending.current = true;
    const token = Symbol();
    sequence.current = token;
    setBusy(true);
    fail("");
    notify("");
    display(undefined);
    try {
      if (kind === "logs") {
        const output = await request<AutomationRunOutput>({
          kind,
          id: task.id,
        });
        if (token === sequence.current) display({ name: task.name, output });
      } else {
        await request({ kind, id: task.id, revision: task.revision });
        if (token !== sequence.current) return;
        notify(
          task.name +
            " · " +
            t(
              kind === "run"
                ? "automation.remoteRequested"
                : "automation.saved",
            ),
        );
        await refresh();
      }
    } catch (cause) {
      if (token !== sequence.current) return;
      if (kind !== "logs") show(undefined);
      fail(
        (kind === "logs"
          ? t("automation.execution.outputFailed")
          : t("automation.remoteUnconfirmed")) +
          " " +
          getErrorMessage(cause, t("common.error")),
      );
    } finally {
      pending.current = false;
      if (token === sequence.current) setBusy(false);
    }
  }
  const rows = report?.tasks
    .map((task) => ({
      ...task,
      scheduleLabel: remoteAutomationSchedule(task.schedule, t),
    }))
    .filter((task) =>
      [task.name, task.schedule, task.scheduleLabel]
        .join(" ")
        .toLowerCase()
        .includes(query.trim().toLowerCase()),
    );
  return (
    <div className="app-page gap-4" aria-busy={busy}>
      <header className="app-toolbar">
        <h1 className="app-page-title mr-auto">
          {t("automation.title")} · {name}
        </h1>
        <input
          type="search"
          className="app-input"
          value={query}
          onChange={(e) => search(e.target.value)}
          placeholder={t("automation.remoteSearch")}
          aria-label={t("automation.remoteSearch")}
        />
        <button
          className="app-button-secondary"
          disabled={busy}
          onClick={() => {
            notify("");
            display(undefined);
            void refresh();
          }}
        >
          <RefreshCw size={14} className={busy ? "animate-spin" : ""} />
          {t("automation.refresh")}
        </button>
      </header>
      {error && (
        <p role="alert" className="break-words text-sm text-danger">
          {error}
        </p>
      )}
      {notice && (
        <p role="status" className="text-sm text-secondary">
          {notice}
        </p>
      )}
      {report?.issues.map((issue, i) => (
        <p key={i} className="text-xs text-warning">
          {issue.source} · {issue.message}
        </p>
      ))}
      {busy && !report && <p role="status">{t("common.loading")}</p>}
      {logs && (
        <section className="app-panel p-3">
          <div className="app-toolbar">
            <h2 className="text-sm">
              {logs.name} · {t("automation.execution.output")}
            </h2>
            <button
              className="app-button-secondary"
              onClick={() => display(undefined)}
            >
              {t("common.close")}
            </button>
          </div>
          {logs.output.truncated && (
            <p>{t("automation.execution.truncated")}</p>
          )}
          <pre className="max-h-64 overflow-auto whitespace-pre-wrap break-words text-xs">
            {logs.output.content ||
              t(
                logs.output.available
                  ? "automation.execution.emptyOutput"
                  : "automation.execution.noOutput",
              )}
          </pre>
        </section>
      )}
      {rows && (
        <div className="overflow-x-auto rounded-xl border border-border-subtle bg-surface">
          <table className="w-full text-left text-xs">
            <thead className="bg-bg-secondary text-muted">
              <tr>
                {["name", "schedule", "status", "nextRun", "lastRun"].map(
                  (key) => (
                    <th key={key} className="px-3 py-3 font-medium">
                      {t("automation.columns." + key)}
                    </th>
                  ),
                )}
                <th className="px-3 text-right font-medium">
                  {t("automation.actions")}
                </th>
              </tr>
            </thead>
            <tbody>
              {rows.map((task) => (
                <tr
                  key={task.id}
                  className="border-t border-border-subtle hover:bg-surface-hover"
                >
                  <td
                    className="min-w-32 break-words p-3 font-medium"
                    title={task.id}
                  >
                    {task.name}
                  </td>
                  <td
                    className="min-w-28 p-3 text-secondary"
                    title={task.schedule}
                  >
                    {task.scheduleLabel}
                  </td>
                  <td className="p-3">
                    <AutomationStatusBadge status={task.status} />
                  </td>
                  <td className="p-3">
                    {automationTime(task.next_run, i18n.language) || "—"}
                  </td>
                  <td className="p-3">
                    {automationTime(task.last_run, i18n.language) || "—"}
                    <div
                      className="max-w-40 truncate text-muted"
                      title={task.last_result ?? undefined}
                    >
                      {task.last_result}
                    </div>
                  </td>
                  <td className="pr-2">
                    <div className="flex justify-end gap-1">
                      {[
                        ...(task.can_run ? ["run" as const] : []),
                        ...(task.can_toggle
                          ? [
                              task.enabled
                                ? ("pause" as const)
                                : ("resume" as const),
                            ]
                          : []),
                        "logs" as const,
                      ].map((kind) => {
                        const Icon = {
                          run: Play,
                          pause: Pause,
                          resume: CalendarCheck,
                          logs: ScrollText,
                        }[kind];
                        const label = t(
                          "automation." +
                            {
                              run: "runNow",
                              pause: "pause",
                              resume: "resume",
                              logs: "execution.output",
                            }[kind],
                        );
                        return (
                          <button
                            key={kind}
                            className="app-button-ghost rounded-md p-1.5 hover:bg-surface-hover disabled:opacity-40"
                            title={label}
                            aria-label={label + " · " + task.name}
                            disabled={busy}
                            onClick={() => void act(task, kind)}
                          >
                            <Icon size={15} />
                          </button>
                        );
                      })}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {!rows.length && (
            <p className="p-4 text-sm text-muted">
              {t(query ? "automation.noMatches" : "automation.empty")}
            </p>
          )}
        </div>
      )}
    </div>
  );
}
