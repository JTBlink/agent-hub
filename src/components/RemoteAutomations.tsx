import { invoke } from "@tauri-apps/api/core";
import { useCallback, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  Power,
  Clock3,
  Pause,
  Play,
  ScrollText,
  RefreshCw,
} from "lucide-react";
import type { AutomationTask, AutomationRunOutput } from "../lib/tauri";
import {
  automationTime,
  HIDE_PAUSED,
  matchesAutomationStatus,
} from "../lib/automation";
import {
  matchesRemoteTask,
  remoteAutomationSchedule,
} from "../lib/remoteAutomationSchedule";
import { getErrorMessage } from "../lib/error";
import { AutomationStatusBadge } from "./AutomationStatusBadge";

import { AutomationStatusFilter } from "./AutomationFilters";
import { getSettings, setSettings } from "../lib/settingsApi";
import {
  RemoteCliPicker,
  type RemoteRegistry,
  type RemoteCli,
} from "./RemoteCliPicker";
import { RemoteAutomationSidebar } from "./RemoteAutomationSidebar";
import { AutomationSearch } from "./AutomationToolbar";

interface Target {
  sidebar?: HTMLDivElement | null;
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
  ticket?: string;
  tasks: Summary[];
  issues: { source: string; message: string }[];
};
type Action = "run" | "pause" | "resume" | "logs";

export function RemoteAutomations({ source, target, name, sidebar }: Target) {
  const { t, i18n } = useTranslation();
  const [registry, setRegistry] = useState<RemoteRegistry>();
  const [provider, setProvider] = useState<RemoteCli>();
  const [pinned, setPinned] = useState(false);
  const [report, show] = useState<Report>();
  const [status, setStatus] = useState<string>(HIDE_PAUSED);
  const [selectedId, select] = useState<string>();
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
    <T,>(request: object, binding?: string) =>
      invoke<T>("herdr_remote_automation", {
        source,
        target,
        request,
        ...(binding ? { binding } : {}),
      }),
    [source, target],
  );
  const refresh = useCallback(
    async (choice?: string) => {
      const token = Symbol();
      sequence.current = token;
      setBusy(true);
      fail("");
      try {
        show(undefined);
        setRegistry(undefined);
        setProvider(undefined);
        display(undefined);
        const inventory = await request<RemoteRegistry>({
          kind: "capabilities",
        });
        if (sequence.current !== token) return;
        const preference = "remote_automation_cli:" + inventory.scope;
        const pin = choice ?? (await getSettings(preference));
        if (sequence.current !== token) return;
        const selected = inventory.providers.find(
          (p) =>
            !p.reason &&
            (pin ? p.binding === pin : !inventory.invalid && p.automatic),
        );
        setRegistry(inventory);
        setPinned(Boolean(pin));
        if (choice === "") await setSettings(preference, "");
        if (
          !selected &&
          (pin || inventory.providers.length || inventory.invalid)
        )
          return;
        if (sequence.current !== token) return;
        const result = await request<Report>(
          { kind: "list" },
          selected?.binding,
        );
        if (sequence.current !== token) return;
        if (choice && selected) {
          await setSettings(preference, choice);
        }
        if (sequence.current === token) {
          setProvider(selected);
          select((id) =>
            id && result.tasks.some((task) => task.id === id) ? id : undefined,
          );
          show(result);
        }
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
    },
    [request, t],
  );
  useEffect(() => {
    void refresh();
    return () => {
      sequence.current = undefined;
    };
  }, [refresh]);
  async function act(task: Summary, kind: Action) {
    if (
      pending.current ||
      busy ||
      !report?.ticket ||
      !provider?.operations.includes(kind)
    )
      return;
    pending.current = true;
    const token = Symbol();
    sequence.current = token;
    setBusy(true);
    fail("");
    notify("");
    display(undefined);
    try {
      if (kind === "logs") {
        const output = await request<AutomationRunOutput>(
          {
            kind,
            id: task.id,
          },
          report.ticket,
        );
        if (token === sequence.current) display({ name: task.name, output });
      } else {
        await request(
          { kind, id: task.id, revision: task.revision },
          report.ticket,
        );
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
      const message = getErrorMessage(cause, t("common.error"));
      if (message.includes("REVISION_CONFLICT") || message.includes("CLI_")) {
        fail(t("automation.cli.refreshRequired"));
        return;
      }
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
  const tasks = report?.tasks.map((task) => ({
    ...task,
    scheduleLabel: remoteAutomationSchedule(task.schedule, t),
  }));
  const rows = tasks?.filter(
    (task) =>
      (!selectedId || selectedId === task.id) &&
      matchesAutomationStatus(task.status, status) &&
      matchesRemoteTask(task, query),
  );
  const reload = () => {
    notify("");
    display(undefined);
    void refresh();
  };
  return (
    <div className="app-page gap-4" aria-busy={busy}>
      <RemoteAutomationSidebar
        container={sidebar}
        name={name}
        busy={busy}
        refresh={reload}
        message={
          tasks
            ? undefined
            : t(
                busy
                  ? "common.loading"
                  : error
                    ? "automation.remoteReadFailed"
                    : "automation.cli.choose",
              )
        }
        tasks={tasks}
        selected={selectedId}
        onSelect={(id) => {
          select(id);
          display(undefined);
          search("");
          setStatus("all");
        }}
      />
      <header className="app-toolbar">
        <h1 className="app-page-title mr-auto">
          {t("automation.title")} · {name}
        </h1>
        <button
          className="app-button-secondary"
          disabled={busy}
          onClick={reload}
        >
          <RefreshCw size={14} className={busy ? "animate-spin" : ""} />
          {t("automation.refresh")}
        </button>
      </header>
      {registry && (
        <RemoteCliPicker
          registry={registry}
          selected={provider}
          pinned={pinned}
          busy={busy}
          legacy={Boolean(report && !provider)}
          choose={(value) => {
            select(undefined);
            notify("");
            void refresh(value);
          }}
        />
      )}
      <div className="flex flex-wrap items-center gap-x-5 gap-y-3">
        <AutomationSearch
          query={query}
          onQuery={(value) => {
            select(undefined);
            search(value);
          }}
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
                <AutomationStatusFilter
                  status={status}
                  onStatus={(value) => {
                    select(undefined);
                    setStatus(value);
                  }}
                />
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
                      ]
                        .filter(
                          (kind) =>
                            report?.ticket &&
                            provider?.operations.includes(kind) &&
                            (kind === "logs" || task.revision != null),
                        )
                        .map((kind) => {
                          const Icon = {
                            run: Play,
                            pause: Pause,
                            resume: Power,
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
                report?.tasks.length || query.trim()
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
