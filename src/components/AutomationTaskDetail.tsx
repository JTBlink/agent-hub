import { useEffect, useRef, useState, type ReactNode } from "react";
import { ArrowLeft, ChevronRight, Clock3, RefreshCw } from "lucide-react";
import { useTranslation } from "react-i18next";
import type { AutomationTask } from "../lib/tauri";
import {
  hasLocalAutomationHost,
  automationTime,
  automationSchedule,
  automationNextRun,
  automationLastResult,
} from "../lib/automation";
import { automationContext } from "../lib/automationContext";
import { AutomationTaskIcon } from "./AutomationTaskIcon";
import { AutomationTaskSource } from "./AutomationTaskSource";
import { AutomationStatusBadge } from "./AutomationStatusBadge";
import { AutomationOriginBadge } from "./AutomationOriginBadge";
import { VscodeButton } from "./VscodeButton";
import { openDirectoryInVscode } from "../lib/openInVscode";
import { CopyPathButton } from "./CopyPathButton";
import { CopyTextButton } from "./CopyTextButton";
import { cn } from "../utils";

import { AutomationAdminNotice } from "./AutomationAdminNotice";
import { AutomationPromptSummary } from "./AutomationPromptSummary";
import { AutomationExecution } from "./AutomationExecution";

const tabs = ["overview", "runs", "technical"] as const;

function Metric({ label, value }: { label: string; value: string }) {
  return (
    <div className="min-w-0">
      <dt className="text-xs font-medium text-muted">{label}</dt>
      <dd className="mt-1.5 whitespace-pre-wrap break-words text-sm font-medium leading-6 text-secondary">
        {value}
      </dd>
    </div>
  );
}

export function AutomationTaskDetail({
  task,
  localName,
  deviceLabels,
  projectName,
  refreshKey,
  loading,
  readFailed,
  onBack,
  onRefresh,
  children,
  actions,
  scopeHeader,
}: {
  task: AutomationTask | undefined;
  localName?: string;
  deviceLabels?: Map<string, string>;
  projectName: string | null;
  refreshKey: number;
  loading: boolean;
  readFailed: boolean;
  onBack: () => void;
  onRefresh: () => void;
  children?: ReactNode;
  actions?: ReactNode;
  scopeHeader?: ReactNode;
}) {
  const { t, i18n } = useTranslation();
  const [tab, setTab] = useState<(typeof tabs)[number]>("overview");
  const [runCount, setRunCount] = useState<number | null>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    const container = heading.current?.closest(".overflow-y-auto");
    if (container) container.scrollTop = 0;
    heading.current?.focus({ preventScroll: true });
  }, [task?.id]);
  const sourceDirectory =
    task?.definition?.script_dir ?? task?.definition?.workdir;
  const unknown = t("automation.unknown");
  const nextRun = automationNextRun(task, i18n.language, t);
  const lastResult = automationLastResult(task, t);
  const technicalFields: { key: string; value: string; copy?: boolean }[] = task
    ? [
        ...(task.identifier
          ? [{ key: "identifier", value: task.identifier }]
          : []),
        ...(task.bundle_id ? [{ key: "bundleId", value: task.bundle_id }] : []),
        { key: "location", value: task.location, copy: true },
      ]
    : [];
  return (
    <div className="app-page gap-5">
      <header className="automation-detail-header flex min-w-0 items-center gap-2">
        {scopeHeader}
        <nav
          aria-label={t("automation.breadcrumb")}
          className={cn(
            "flex min-w-0 flex-1 items-center gap-1.5 text-sm",
            scopeHeader && "border-l border-border-subtle pl-2",
          )}
        >
          <button
            type="button"
            onClick={onBack}
            aria-label={t("automation.title")}
            title={t("automation.title")}
            className="shrink-0 rounded py-1 text-muted hover:text-primary focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent"
          >
            <Clock3 aria-hidden="true" size={15} className="hidden" />
            <span>{t("automation.title")}</span>
          </button>
          <ChevronRight
            aria-hidden="true"
            className="h-3.5 w-3.5 shrink-0 text-faint"
          />
          <span
            aria-current="page"
            title={task?.name}
            className="truncate font-medium text-secondary"
          >
            {task?.name || t("automation.details")}
          </span>
        </nav>
        <VscodeButton
          className="shrink-0"
          labelClassName="automation-editor-label"
          disabled={!sourceDirectory}
          title={t("automation.openScriptDir")}
          onOpen={
            sourceDirectory
              ? () => openDirectoryInVscode(sourceDirectory)
              : undefined
          }
        />
      </header>
      <div className="flex min-w-0 items-center gap-4 border-b border-border-subtle">
        <button
          type="button"
          onClick={onBack}
          aria-label={t("automation.backToList")}
          title={t("automation.backToList")}
          className="app-button-ghost rounded-md hover:bg-surface-hover disabled:cursor-not-allowed disabled:opacity-40 focus-visible:ring-2 focus-visible:ring-accent mb-1 p-2 focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent"
        >
          <ArrowLeft aria-hidden="true" className="h-4 w-4" />
        </button>
        <div
          role="tablist"
          aria-label={t("automation.details")}
          className="flex min-w-0 gap-5 overflow-x-auto"
        >
          {tabs.map((value, index) => (
            <button
              key={value}
              type="button"
              role="tab"
              id={`automation-detail-tab-${value}`}
              aria-selected={tab === value}
              aria-controls={`automation-detail-panel-${value}`}
              tabIndex={tab === value ? 0 : -1}
              onClick={() => setTab(value)}
              onKeyDown={(event) => {
                const next =
                  event.key === "ArrowRight"
                    ? (index + 1) % tabs.length
                    : event.key === "ArrowLeft"
                      ? (index + tabs.length - 1) % tabs.length
                      : event.key === "Home"
                        ? 0
                        : event.key === "End"
                          ? tabs.length - 1
                          : null;
                if (next === null) return;
                event.preventDefault();
                setTab(tabs[next]);
                document
                  .getElementById(`automation-detail-tab-${tabs[next]}`)
                  ?.focus();
              }}
              className={cn(
                "whitespace-nowrap border-b-2 px-1 py-3 text-sm font-medium transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent focus-visible:-outline-offset-2",
                tab === value
                  ? "border-accent text-primary"
                  : "border-transparent text-muted hover:text-primary",
              )}
            >
              {t(`automation.detailTabs.${value}`)}
              {value === "runs" && runCount !== null && (
                <span className="ml-1.5 text-xs text-muted">{runCount}</span>
              )}
            </button>
          ))}
        </div>
        <button
          type="button"
          onClick={onRefresh}
          disabled={loading}
          aria-label={t("automation.refresh")}
          title={t("automation.refresh")}
          className="app-button-ghost ml-auto mb-1 shrink-0"
        >
          <RefreshCw
            aria-hidden="true"
            className={cn("h-3.5 w-3.5", loading && "animate-spin")}
          />
        </button>
      </div>
      <header className="flex flex-wrap items-start justify-between gap-4 border-b border-border-subtle pb-5">
        <div className="flex min-w-0 flex-1 basis-[320px] items-start gap-3">
          {task && (
            <AutomationTaskIcon task={task} className="mt-0.5 h-10 w-10" />
          )}
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
              <div className="flex min-w-0 items-center gap-1.5">
                <h1
                  ref={heading}
                  tabIndex={-1}
                  className="min-w-0 break-words text-xl font-semibold leading-7 tracking-tight text-primary outline-none"
                >
                  {task?.name || t("automation.details")}
                </h1>
                <CopyTextButton
                  text={task ? automationContext(task, projectName, t) : ""}
                  disabled={!task?.name}
                  label={t("automation.copyContext")}
                  copiedMessage={t("automation.contextCopied")}
                  className="h-7 w-7 justify-center p-1.5"
                />
              </div>
              {task && <AutomationTaskSource key={task.id} task={task} />}
              {task && <AutomationOriginBadge origin={task.origin} />}
              {task && (
                <AutomationStatusBadge
                  status={task.status}
                  className="rounded-full border border-border px-2 py-0.5"
                />
              )}
            </div>
            {task?.definition?.description && (
              <p className="mt-1.5 whitespace-pre-line break-words text-sm leading-6 text-secondary">
                {task.definition.description}
              </p>
            )}
            {task && (
              <p
                title={task.project ?? undefined}
                className="mt-1.5 break-all text-sm leading-6 text-muted"
              >
                {task.pending_project
                  ? t("automation.pendingProject", {
                      name: task.pending_project,
                    })
                  : projectName || t("automation.noProject")}
              </p>
            )}
          </div>
        </div>
        <div className="flex max-w-full flex-wrap items-center gap-2">
          {actions}
        </div>
      </header>
      <AutomationAdminNotice required={task?.requires_admin} />
      {children}
      {!task ? (
        <p role="status" className="py-10 text-center text-sm text-muted">
          {loading
            ? t("common.loading")
            : readFailed
              ? t("automation.loadFailed")
              : t("automation.taskUnavailable")}
        </p>
      ) : (
        <>
          <div
            role="tabpanel"
            id="automation-detail-panel-overview"
            aria-labelledby="automation-detail-tab-overview"
            hidden={tab !== "overview"}
            tabIndex={0}
            className="space-y-4 outline-none focus-visible:ring-2 focus-visible:ring-accent"
          >
            <dl
              aria-label={t("automation.scheduleSummary")}
              className="grid grid-cols-2 gap-x-7 gap-y-5 rounded-lg border border-border-subtle bg-surface px-5 py-4 lg:grid-cols-4"
            >
              <Metric
                label={t("automation.columns.schedule")}
                value={automationSchedule(task, t)}
              />
              <Metric label={t("automation.columns.nextRun")} value={nextRun} />
              <Metric
                label={t("automation.columns.host")}
                value={
                  !hasLocalAutomationHost(task)
                    ? (deviceLabels?.get(
                        task.definition?.execution_device?.id ?? "unassigned",
                      ) ??
                      task.definition?.execution_device?.name ??
                      t("automation.syncScope.unassigned"))
                    : localName || t("automation.localHost")
                }
              />
              {task.origin === "agent_hub" && task.definition && (
                <Metric
                  label={t("automation.syncScope.label")}
                  value={t(
                    `automation.syncScope.${task.definition.sync_scope ?? "shared"}`,
                  )}
                />
              )}
              <Metric
                label={t("automation.columns.source")}
                value={t(`automation.sources.${task.source}`)}
              />
              {task.origin === "agent_hub" && (
                <Metric
                  label={t("automation.packageVersion")}
                  value={
                    task.definition?.package_options?.version ??
                    t("automation.unversioned")
                  }
                />
              )}
            </dl>
            <dl
              aria-label={t("automation.runSummary")}
              className="grid grid-cols-1 gap-5 rounded-lg border border-border-subtle bg-bg-secondary px-5 py-4 sm:grid-cols-2"
            >
              <Metric
                label={t("automation.columns.lastRun")}
                value={automationTime(task.last_run, i18n.language) || unknown}
              />
              <Metric
                label={t("automation.columns.lastResult")}
                value={lastResult}
              />
            </dl>
            {task.prompt && (
              <AutomationPromptSummary
                prompt={task.prompt}
                definition={task.definition}
              />
            )}
            {task.command && (
              <section className="overflow-hidden rounded-lg border border-border-subtle bg-surface">
                <h2 className="border-b border-border-subtle px-5 py-3 text-sm font-semibold text-secondary">
                  {t("automation.command")}
                </h2>
                <pre className="whitespace-pre-wrap break-all px-5 py-4 text-xs leading-6 text-secondary">
                  {task.command}
                </pre>
              </section>
            )}
            {!task.can_edit && (
              <p className="text-xs leading-6 text-muted">
                {t(
                  task.is_package
                    ? "automation.syncScope.readOnly"
                    : "automation.externalReadOnly",
                )}
              </p>
            )}
            {!task.prompt && !task.command && (
              <p className="py-3 text-sm text-muted">
                {t("automation.noContent")}
              </p>
            )}
          </div>
          <div
            role="tabpanel"
            id="automation-detail-panel-runs"
            aria-labelledby="automation-detail-tab-runs"
            hidden={tab !== "runs"}
            tabIndex={0}
            className="outline-none focus-visible:ring-2 focus-visible:ring-accent"
          >
            {tab === "runs" && (
              <AutomationExecution
                key={task.id}
                task={task}
                refreshKey={refreshKey}
                onCount={setRunCount}
              />
            )}
          </div>
          <div
            role="tabpanel"
            id="automation-detail-panel-technical"
            aria-labelledby="automation-detail-tab-technical"
            hidden={tab !== "technical"}
            tabIndex={0}
            className="outline-none focus-visible:ring-2 focus-visible:ring-accent"
          >
            <dl className="divide-y divide-border-subtle rounded-lg border border-border-subtle bg-surface">
              {technicalFields.map((field) => (
                <div
                  key={field.key}
                  className="grid gap-2 px-5 py-4 sm:grid-cols-[160px_minmax(0,1fr)]"
                >
                  <dt className="text-xs text-muted">
                    {t(`automation.columns.${field.key}`)}
                  </dt>
                  <dd className="flex min-w-0 items-start gap-2 text-secondary">
                    <span className="min-w-0 select-text break-all font-mono text-xs leading-6">
                      {field.value}
                    </span>
                    {field.copy && <CopyPathButton path={field.value} />}
                  </dd>
                </div>
              ))}
            </dl>
          </div>
        </>
      )}
    </div>
  );
}
