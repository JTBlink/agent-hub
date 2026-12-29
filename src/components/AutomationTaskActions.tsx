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
import { CardActionMenu, type CardAction } from "./CardActionMenu";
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
  const ToggleIcon = paused ? CalendarCheck : Pause;
  const toggleLabel = t(paused ? "automation.resume" : "automation.pause");
  const blocked = busy || task.status === "running";
  const mustResume =
    task.source === "hermes" &&
    ["paused", "completed", "error"].includes(task.status);
  const canCopy =
    task.origin === "agent_hub" &&
    (localCopy ? !task.pending_project : task.can_edit) &&
    task.definition &&
    !task.is_builtin &&
    !!onCopy;
  const copyLabel = t(localCopy ? "automation.copyLocal" : "automation.copy");
  const secondary =
    "app-button-secondary rounded-lg focus-visible:ring-2 focus-visible:ring-accent";
  const iconButton = "app-button-ghost rounded-md";
  const toggle = task.can_edit &&
    !task.needs_assignment &&
    task.definition &&
    task.definition.schedule.kind !== "manual" && (
      <button
        type="button"
        disabled={blocked || !!task.pending_project}
        onClick={onToggle}
        aria-label={compact ? toggleLabel + " · " + task.name : toggleLabel}
        title={toggleLabel}
        className={compact ? iconButton : secondary}
      >
        <ToggleIcon aria-hidden="true" size={14} />
        {!compact &&
          t(paused ? "automation.enableShort" : "automation.disableShort")}
      </button>
    );
  const run = task.can_run && (
    <button
      type="button"
      disabled={blocked || mustResume}
      onClick={onRun}
      aria-label={t("automation.runTask", { name: task.name })}
      title={t(mustResume ? "automation.resumeBeforeRun" : "automation.runNow")}
      className={
        compact
          ? iconButton
          : "app-button-primary rounded-lg border-transparent bg-success hover:bg-success hover:brightness-110 focus-visible:ring-2 focus-visible:ring-accent"
      }
    >
      {pending ? (
        <Loader2 aria-hidden="true" size={14} className="animate-spin" />
      ) : (
        <Play aria-hidden="true" size={14} />
      )}
      {!compact && t("automation.runNow")}
    </button>
  );
  if (compact)
    return (
      <div className="flex max-w-full shrink-0 flex-wrap items-center gap-1.5">
        {canCopy && (
          <button
            type="button"
            disabled={busy}
            onClick={onCopy}
            aria-label={t(
              localCopy ? "automation.copyLocalTask" : "automation.copyTask",
              { name: task.name },
            )}
            title={copyLabel}
            className={iconButton}
          >
            <Copy aria-hidden="true" size={14} />
          </button>
        )}
        {run}
        {toggle}
      </div>
    );

  const menu: CardAction[] = [];
  if (canCopy)
    menu.push({
      key: "copy",
      label: copyLabel,
      icon: <Copy size={14} />,
      disabled: busy,
      onSelect: onCopy,
    });
  if (task.is_package && onExport)
    menu.push({
      key: "export",
      label: t("automation.exportPackage"),
      icon: <Download size={14} />,
      disabled: busy,
      onSelect: onExport,
    });
  if (
    task.origin === "agent_hub" &&
    !task.is_package &&
    task.source !== "hermes" &&
    onMigrate
  )
    menu.push({
      key: "migrate",
      label: t("automation.migratePackage"),
      icon: <FolderInput size={14} />,
      disabled: blocked,
      onSelect: onMigrate,
    });
  if (task.can_edit && !task.needs_assignment)
    menu.push({
      key: "remove",
      label: t("automation.remove"),
      icon: <Trash2 size={14} />,
      disabled: blocked,
      danger: true,
      separatorBefore: menu.length > 0,
      onSelect: onRemove,
    });
  return (
    <div className="flex max-w-full flex-wrap items-center gap-2">
      {toggle}
      {task.can_edit && (
        <button
          type="button"
          disabled={busy}
          onClick={onEdit}
          aria-label={t("automation.edit")}
          title={t("automation.edit")}
          className={secondary}
        >
          <Pencil aria-hidden="true" size={14} />
          {t("common.edit")}
        </button>
      )}
      {run}
      <CardActionMenu
        label={t("automation.more")}
        actions={menu}
        triggerClassName="h-8 w-8"
      />
    </div>
  );
}
