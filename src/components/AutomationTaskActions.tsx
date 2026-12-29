import {
  Pencil,
  Play,
  Pause,
  CalendarCheck,
  Trash2,
  Loader2,
  Download,
  FolderInput,
  Copy,
} from "lucide-react";
import { useTranslation } from "react-i18next";
import type { AutomationTask } from "../lib/tauri";

export function AutomationTaskActions({
  task,
  busy,
  pending,
  onRun,
  onEdit,
  onCopy,
  onToggle,
  onRemove,
  compact = false,
  onExport,
  onMigrate,
}: {
  task: AutomationTask;
  busy: boolean;
  pending: boolean;
  compact?: boolean;
  onRun: () => void;
  onEdit: () => void;
  onCopy?: () => void;
  onToggle: () => void;
  onRemove: () => void;
  onExport?: () => void;
  onMigrate?: () => void;
}) {
  const { t } = useTranslation();
  const localCopy =
    task.is_package &&
    (task.needs_assignment || (task.status === "read_only" && !task.can_edit));
  const paused = task.definition?.enabled === false;
  const toggleLabel = t(paused ? "automation.resume" : "automation.pause");
  const blocked = busy || task.status === "running";
  const mustResume =
    task.source === "hermes" &&
    ["paused", "completed", "error"].includes(task.status);
  return (
    <div className="flex max-w-full shrink-0 flex-wrap items-center gap-1.5">
      {task.origin === "agent_hub" &&
        (localCopy ? !task.pending_project : task.can_edit) &&
        task.definition &&
        !task.is_builtin &&
        onCopy && (
          <button
            type="button"
            disabled={busy}
            onClick={onCopy}
            aria-label={t(
              localCopy ? "automation.copyLocalTask" : "automation.copyTask",
              { name: task.name },
            )}
            title={t(localCopy ? "automation.copyLocal" : "automation.copy")}
            className={
              compact
                ? "app-button-ghost rounded-md p-1.5 hover:bg-surface-hover disabled:cursor-not-allowed disabled:opacity-40 focus-visible:ring-2 focus-visible:ring-accent"
                : "app-button-secondary"
            }
          >
            <Copy aria-hidden="true" className="h-3.5 w-3.5" />
            {!compact &&
              t(localCopy ? "automation.copyLocal" : "automation.copy")}
          </button>
        )}
      {!compact && task.is_package && onExport && (
        <button
          type="button"
          disabled={busy}
          className="app-button-secondary"
          onClick={onExport}
        >
          <Download className="h-3.5 w-3.5" />
          {t("automation.exportPackage")}
        </button>
      )}
      {!compact &&
        task.origin === "agent_hub" &&
        !task.is_package &&
        task.source !== "hermes" &&
        onMigrate && (
          <button
            type="button"
            disabled={blocked}
            className="app-button-secondary"
            onClick={onMigrate}
          >
            <FolderInput className="h-3.5 w-3.5" />
            {t("automation.migratePackage")}
          </button>
        )}
      {task.can_run && (
        <button
          type="button"
          disabled={blocked || mustResume}
          onClick={onRun}
          aria-label={t("automation.runTask", { name: task.name })}
          title={t(
            mustResume ? "automation.resumeBeforeRun" : "automation.runNow",
          )}
          className={
            compact
              ? "app-button-ghost rounded-md hover:bg-surface-hover disabled:cursor-not-allowed disabled:opacity-40 focus-visible:ring-2 focus-visible:ring-accent p-1.5"
              : "app-button-secondary"
          }
        >
          {pending ? (
            <Loader2 aria-hidden="true" className="h-3.5 w-3.5 animate-spin" />
          ) : (
            <Play aria-hidden="true" className="h-3.5 w-3.5" />
          )}
          {!compact && t("automation.runNow")}
        </button>
      )}
      {task.can_edit &&
        !task.needs_assignment &&
        task.definition &&
        task.definition.schedule.kind !== "manual" && (
          <button
            type="button"
            disabled={blocked || !!task.pending_project}
            onClick={onToggle}
            aria-label={compact ? toggleLabel + " · " + task.name : toggleLabel}
            title={toggleLabel}
            className="app-button-ghost rounded-md hover:bg-surface-hover disabled:cursor-not-allowed disabled:opacity-40 focus-visible:ring-2 focus-visible:ring-accent p-1.5"
          >
            {paused ? (
              <CalendarCheck aria-hidden="true" size={15} />
            ) : (
              <Pause aria-hidden="true" size={15} />
            )}
          </button>
        )}
      {!compact && task.can_edit && (
        <>
          <button
            type="button"
            disabled={busy}
            onClick={onEdit}
            aria-label={t("automation.edit")}
            title={t("automation.edit")}
            className="app-button-secondary"
          >
            <Pencil aria-hidden="true" className="h-3.5 w-3.5" />
            {t("automation.edit")}
          </button>
          {!task.needs_assignment && (
            <button
              type="button"
              disabled={blocked}
              onClick={onRemove}
              aria-label={t("automation.remove")}
              title={t("automation.remove")}
              className="app-button-ghost rounded-md hover:bg-surface-hover disabled:cursor-not-allowed disabled:opacity-40 focus-visible:ring-2 focus-visible:ring-accent p-2 text-danger"
            >
              <Trash2 className="h-4 w-4" />
            </button>
          )}
        </>
      )}
    </div>
  );
}
