import { createPortal } from "react-dom";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Monitor, Server } from "lucide-react";
import {
  automationProjectName,
  hasLocalAutomationHost,
} from "../lib/automation";
import type {
  AutomationDraft,
  AutomationExecutionDevice,
  AutomationTask,
  Project,
} from "../lib/tauri";
import { ThemedSelect } from "./ThemedSelect";
import { ConfirmDialog } from "./ConfirmDialog";

export type AssignmentControls = {
  localName: string;
  devices: AutomationExecutionDevice[];
  projectOptions: { path: string; label: string }[];
  busy: boolean;
  save: (task: AutomationTask, draft: AutomationDraft) => Promise<boolean>;
};

const LOCAL_DEVICE = "local";
const trigger =
  "h-7 w-fit max-w-full cursor-pointer gap-1 border-0 bg-transparent px-0 text-xs text-secondary hover:text-accent";
export function AutomationAssignmentCells({
  task,
  projects,
  controls,
}: {
  task: AutomationTask;
  projects: Project[];
  controls: AssignmentControls;
}) {
  const { t } = useTranslation();
  const [target, setTarget] = useState<AutomationExecutionDevice>();
  const { localName, devices, busy, save } = controls;
  const draft = task.definition;
  const nonLocal = !hasLocalAutomationHost(task);
  const editable =
    task.origin === "agent_hub" &&
    task.can_edit &&
    task.is_package &&
    draft &&
    (!nonLocal || task.needs_assignment);
  const disabled = busy || task.status === "running";
  const project = task.pending_project
    ? t("automation.pendingProject", { name: task.pending_project })
    : automationProjectName(task.project, projects) || "—";
  const unassignedLabel =
    editable && task.needs_assignment
      ? t("automation.syncScope.chooseDevice")
      : t("automation.syncScope.unassigned");
  const name = nonLocal
    ? (draft?.execution_device?.name ?? unassignedLabel)
    : localName;
  const path = draft?.workdir ?? "";
  const Icon = nonLocal ? Server : Monitor;
  return (
    <>
      <td
        className="truncate px-2 py-2 text-tertiary"
        title={task.project ?? undefined}
      >
        {editable && !nonLocal ? (
          <ThemedSelect
            fitContent
            aria-label={t("automation.changeProject", { name: task.name })}
            value={path}
            disabled={disabled}
            className={trigger}
            renderValue={() => project}
            onChange={(e) => {
              const workdir = e.target.value || null;
              if (workdir !== draft.workdir)
                void save(task, { ...draft, workdir });
            }}
          >
            <option value="" disabled={!!task.pending_project}>
              {t("automation.unassignedProject")}
            </option>
            {path && !projects.some((p) => p.path === path) && (
              <option value={path}>{project}</option>
            )}
            {controls.projectOptions.map((option) => (
              <option key={option.path} value={option.path} title={option.path}>
                {option.label}
              </option>
            ))}
          </ThemedSelect>
        ) : (
          project
        )}
      </td>
      <td
        className="px-2 py-2 text-tertiary"
        title={
          editable && task.pending_project
            ? t("automation.pendingProjectHelp", { name: task.pending_project })
            : name
        }
      >
        {editable ? (
          <ThemedSelect
            fitContent
            leadingIcon={<Icon size={14} className="shrink-0 text-muted" />}
            aria-label={t("automation.changeDevice", { name: task.name })}
            value={task.needs_assignment ? "" : LOCAL_DEVICE}
            disabled={disabled || !!task.pending_project}
            className={trigger}
            renderValue={() => name}
            onChange={(e) => {
              if (task.needs_assignment && e.target.value === LOCAL_DEVICE) {
                void save(task, {
                  ...draft,
                  sync_scope: "shared",
                  enabled: false,
                });
                return;
              }
              setTarget(devices.find((d) => d.id === e.target.value));
            }}
          >
            {task.needs_assignment && (
              <option disabled value="">
                {name}
              </option>
            )}
            <option value={LOCAL_DEVICE}>
              {localName} · {t("automation.localHost")}
            </option>
            {devices.map((d) => (
              <option key={d.id} value={d.id}>
                {d.name} · {d.id.slice(0, 6)}
              </option>
            ))}
            {!devices.length && (
              <option disabled value="empty">
                {t("automation.syncScope.noPeers")}
              </option>
            )}
          </ThemedSelect>
        ) : (
          <span className="flex items-center gap-1.5">
            <Icon size={14} className="shrink-0" />
            <span className="truncate">{name}</span>
          </span>
        )}
        {task.origin === "agent_hub" && draft && (
          <span className="block truncate text-xs text-muted">
            {!nonLocal &&
              draft.sync_scope !== "local" &&
              localName !== t("automation.localHost") &&
              t("automation.localHost") + " · "}
            {t(`automation.syncScope.${draft.sync_scope ?? "shared"}`)}
          </span>
        )}
        {target &&
          editable &&
          createPortal(
            <ConfirmDialog
              open
              tone="warning"
              title={t("automation.handoffTitle", { name: task.name })}
              message={t("automation.handoffMessage", { name: target.name })}
              confirmLabel={t("automation.handoffConfirm")}
              onClose={() => setTarget(undefined)}
              onConfirm={async () => {
                const saved = await save(task, {
                  ...draft,
                  sync_scope: "shared",
                  execution_device: target,
                  enabled: false,
                });
                if (!saved) return false;
              }}
            />,
            document.body,
          )}
      </td>
    </>
  );
}
