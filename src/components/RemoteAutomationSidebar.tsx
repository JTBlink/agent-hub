import { RefreshCw } from "lucide-react";
import { useState } from "react";
import { createPortal } from "react-dom";
import { useTranslation } from "react-i18next";
import type { AutomationTask } from "../lib/tauri";
import { matchesRemoteTask } from "../lib/remoteAutomationSchedule";
import { AutomationSearch } from "./AutomationToolbar";

type Task = Pick<AutomationTask, "id" | "name" | "status"> & {
  scheduleLabel: string;
  schedule: string;
};

type Props = {
  container?: HTMLDivElement | null;
  name: string;
  refresh: () => void;
  busy?: boolean;
  message?: string;
  tasks?: Task[];
  selected?: string;
  onSelect?: (id?: string) => void;
};

// The remote CLI supplies summaries, without the local group settings or task definitions.
export function RemoteAutomationSidebar({
  container,
  name,
  refresh,
  busy,
  message,
  tasks,
  selected,
  onSelect,
}: Props) {
  const { t } = useTranslation();
  const [query, search] = useState("");
  if (!container) return null;
  const members = tasks?.filter((task) => matchesRemoteTask(task, query));
  return createPortal(
    <>
      <div className="group-caption line">
        <h2 className="grow machine-name" title={name} aria-live="polite">
          {name}
        </h2>
        <button
          className="app-button-ghost"
          disabled={busy}
          onClick={refresh}
          title={t("automation.refresh")}
          aria-label={t("automation.refresh")}
        >
          <RefreshCw size={14} className={busy ? "animate-spin" : ""} />
        </button>
      </div>
      {tasks && (
        <>
          <div className="line my-2">
            <AutomationSearch
              query={query}
              onQuery={search}
              label={t("automation.remoteSearch")}
            />
          </div>
          <div className="line">
            <button
              className="grow group-all"
              aria-pressed={!selected}
              onClick={() => {
                search("");
                onSelect?.();
              }}
            >
              {t("automation.groups.all")} <small>{tasks.length}</small>
            </button>
          </div>
          {members?.map((task) => (
            <div className="line hover:bg-surface-hover" key={task.id}>
              <button
                className="member grow"
                data-status={task.status}
                title={task.name}
                aria-current={selected === task.id ? "page" : undefined}
                onClick={() => onSelect?.(task.id)}
              >
                <span>{task.name}</span>
                <small>{t(`automation.states.${task.status}`)}</small>
              </button>
            </div>
          ))}
          {!members?.length && (
            <p>
              {t(tasks.length ? "automation.noMatches" : "automation.empty")}
            </p>
          )}
        </>
      )}
      {message && (
        <p role="status" className="text-xs text-muted">
          {message}
        </p>
      )}
    </>,
    container,
  );
}
