import { invoke } from "@tauri-apps/api/core";
import { useCallback, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  CalendarCheck,
  Clock3,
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

import { AutomationStatusFilter } from "./AutomationFilters";
import { AutomationSearch } from "./AutomationToolbar";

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
  const [status, setStatus] = useState("all");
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
    .filter((task) => status === "all" || task.status === status)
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
      <div className="flex flex-wrap items-center gap-x-5 gap-y-3">
        <AutomationSearch
          query={query}
          onQuery={search}
          label={t("automation.remoteSearch")}
        />
        {rows && (
          <p role="status" className="text-xs text-muted">
            {t("automation.shownCount", { count: rows.length })}
          </p>
        )}
      </div>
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
          <table className="w-full min-w-[46rem] table-fixed border-collapse text-left text-xs">
            <caption className="sr-only">
              {t("automation.title")} · {name}
            </caption>
            <colgroup>
              <col className="w-[30%]" />
              <col />
              <col />
              <col />
              <col className="w-[5.75rem]" />
              <col className="w-28" />
            </colgroup>
            <thead className="border-b border-border-subtle bg-bg-secondary text-muted">
              <tr>
                {["name", "schedule", "nextRun", "lastRun"].map((key) => (
                  <th
                    key={key}
                    scope="col"
                    className="px-2 py-3 font-medium first:pl-8"
                  >
                    {t("automation.columns." + key)}
                  </th>
                ))}
                <AutomationStatusFilter status={status} onStatus={setStatus} />
                <th scope="col">
                  <span className="sr-only">{t("automation.actions")}</span>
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
                    className="px-2 py-3 text-[13px] font-medium"
                    title={task.name + " · " + task.id}
                  >
                    <div className="flex items-center gap-3 pl-2">
                      <Clock3
                        aria-hidden="true"
                        className="size-5 shrink-0 text-muted"
                      />
                      <span className="truncate">{task.name}</span>
                    </div>
                  </td>
                  <td
                    className="truncate px-2 py-3 text-secondary"
                    title={task.schedule}
                  >
                    {task.scheduleLabel}
                  </td>
                  <td className="px-2 py-3 text-secondary">
                    {automationTime(task.next_run, i18n.language) || "—"}
                  </td>
                  <td className="px-2 py-3 text-secondary">
                    {automationTime(task.last_run, i18n.language) || "—"}
                    <div
                      className="max-w-40 truncate text-muted"
                      title={task.last_result ?? undefined}
                    >
                      {task.last_result}
                    </div>
                  </td>
                  <td className="px-2 py-3 text-secondary">
                    <AutomationStatusBadge status={task.status} />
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
              {t(
                query.trim() || status !== "all"
                  ? "automation.noMatches"
                  : "automation.empty",
              )}
            </p>
          )}
        </div>
      )}
    </div>
  );
}
