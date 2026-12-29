import { AutomationActionsEditor } from "./AutomationActionsEditor";
import { invalidAutomationActions } from "../lib/automationActions";
import { AutomationScheduleInput } from "./AutomationScheduleInput";
import { useEffect, useRef, useState } from "react";
import { AutomationTaskContent } from "./AutomationTaskContent";
import { AutomationAgentField } from "./AutomationAgentField";
import { automationPromptFile, automationAgentConfig } from "../lib/automation";
import { LEGACY_DEFAULT_AUTOMATION_AGENT } from "../lib/automationAgents";
import {
  automationPrompts,
  invalidAutomationVariables,
} from "../lib/automationPrompts";
import { externalAutomationScriptDirectory } from "../lib/automationScriptDirectory";
import { AutomationWorkdirField } from "./AutomationWorkdirField";
import { AutomationProjectField } from "./AutomationProjectField";
import { AutomationTemplatePicker } from "./AutomationTemplatePicker";
import { X, Loader2, Sparkles } from "lucide-react";
import { useTranslation } from "react-i18next";
import {
  getAutomationBackups,
  getAutomationTemplates,
  type AutomationDraft,
  type AutomationSyncScope,
  type AutomationTask,
} from "../lib/tauri";
import { getErrorMessage } from "../lib/error";
import { AutomationAdminNotice } from "./AutomationAdminNotice";
import { AutomationVersionField } from "./AutomationVersionField";
import { ThemedSelect } from "./ThemedSelect";
import { ToggleSwitch } from "./ToggleSwitch";
import { ConfirmDialog } from "./ConfirmDialog";
import { useLocation, useNavigate } from "react-router-dom";
import { rememberAutomationEditor } from "../lib/automationEditorNavigation";

export function AutomationEditor({
  task,
  initialDraft,
  restoreBackup = false,
  initialInactivePrompt = "",
  hermesInstalled,
  onClose,
  onSave,
}: {
  task?: AutomationTask;
  initialDraft?: AutomationDraft;
  restoreBackup?: boolean;
  initialInactivePrompt?: string;
  hermesInstalled: boolean;
  onClose: () => void;
  onSave: (draft: AutomationDraft) => Promise<void>;
}) {
  const { t, i18n } = useTranslation();
  const navigate = useNavigate();
  const location = useLocation();
  const [draft, setDraft] = useState<AutomationDraft>(
    initialDraft ??
      task?.definition ?? {
        package_options: { version: "1.0.0", dependencies: [], hermes: null },
        name: "",
        provider: "system",
        content: "",
        workdir: null,
        schedule: { kind: "daily", hour: 9, minute: 0, weekdays: true },
        enabled: !restoreBackup,
      },
  );
  const originalDraft = useRef(draft);
  const [leavingForDiscovery, setLeavingForDiscovery] = useState(false);
  const leaving = useRef(false);
  leaving.current = leavingForDiscovery;
  const [busy, setBusy] = useState(false);
  const [selectingAgent, setSelectingAgent] = useState(false);
  const [launchValid, setLaunchValid] = useState(true);
  const [inactivePrompt, setInactivePrompt] = useState(initialInactivePrompt);
  const [picker, setPicker] = useState<"backup" | null>(
    restoreBackup ? "backup" : null,
  );
  const [error, setError] = useState<string | null>(null);
  const pending = useRef(false);
  const panel = useRef<HTMLFormElement>(null);
  const name = useRef<HTMLInputElement>(null);
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    const previous = document.activeElement;
    name.current?.focus();
    const keydown = (event: KeyboardEvent) => {
      if (leaving.current) return;
      // A native child modal owns keyboard navigation and Escape until closed.
      if (
        event.target instanceof HTMLElement &&
        event.target.closest('dialog[open], [role="alertdialog"]')
      )
        return;
      if (
        event.key === "Escape" &&
        event.target instanceof HTMLElement &&
        event.target.closest('[role="combobox"][aria-expanded="true"]')
      )
        return;
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopImmediatePropagation();
        if (!pending.current) close.current();
      }
      if (event.key !== "Tab") return;
      const nodes = [
        ...(panel.current?.querySelectorAll<HTMLElement>(
          'button:not(:disabled), input:not(:disabled), textarea:not(:disabled), select:not(:disabled), [tabindex="0"]',
        ) ?? []),
      ].filter((node) => !node.hidden);
      const first = nodes[0];
      const last = nodes.at(-1);
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last?.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first?.focus();
      }
    };
    window.addEventListener("keydown", keydown, true);
    return () => {
      window.removeEventListener("keydown", keydown, true);
      if (previous instanceof HTMLElement && previous.isConnected)
        previous.focus();
    };
  }, []);
  useEffect(() => {
    if (picker)
      panel.current
        ?.querySelector<HTMLButtonElement>("section button")
        ?.focus();
    else name.current?.focus();
  }, [picker]);
  const openDiscovery = () => {
    onClose();
    navigate("/discover?type=automations&automationSource=recommended");
  };
  const discover = () => {
    if (
      JSON.stringify(draft) !== JSON.stringify(originalDraft.current) ||
      inactivePrompt
    )
      setLeavingForDiscovery(true);
    else openDiscovery();
  };
  const openAgentSettings = (agentKey: string) => {
    const id = rememberAutomationEditor({
      draft,
      task,
      restoreBackup,
      inactivePrompt,
    });
    navigate(location.pathname + location.search + location.hash, {
      replace: true,
      state: { ...location.state, automationEditorResume: id },
    });
    navigate(
      agentKey
        ? `/settings?agent=${encodeURIComponent(agentKey)}#agents`
        : "/settings#agents",
      { state: { automationSettingsReturn: true } },
    );
  };
  const update = (value: Partial<AutomationDraft>) =>
    setDraft((previous) => ({ ...previous, ...value }));
  const externalNative =
    !!task && task.origin !== "agent_hub" && task.source !== "hermes";
  const managed = !task || task.origin === "agent_hub";
  const scope = draft.sync_scope ?? (task ? "shared" : "backup");
  const schedule = draft.schedule;
  const scriptDir = externalNative
    ? externalAutomationScriptDirectory(draft.content, draft.workdir)
    : (draft.script_dir ?? task?.definition?.workdir ?? null);
  const herdrConfig = automationAgentConfig(draft);
  const savedAgentConfig =
    task?.definition && automationAgentConfig(task.definition);
  const savedLegacyConfig =
    savedAgentConfig?.agent === LEGACY_DEFAULT_AUTOMATION_AGENT
      ? savedAgentConfig.file.content
      : undefined;
  const promptFile = automationPromptFile(draft);
  const prompts = automationPrompts(
    draft,
    t("automation.defaultPromptVariant"),
  );
  const invalidPrompts =
    (!!promptFile || draft.provider === "hermes") &&
    (prompts.invalid ||
      invalidAutomationVariables(prompts.variants) ||
      prompts.variants.some(
        (variant) => !variant.name.trim() || !variant.content.trim(),
      ));
  const loadSynced = async () => {
    if (!task || pending.current) return;
    pending.current = true;
    setBusy(true);
    setError(null);
    try {
      const [rows, catalog] = await Promise.all([
        getAutomationBackups(),
        getAutomationTemplates(i18n.resolvedLanguage ?? i18n.language),
      ]);
      const row = rows.find(
        (item) => item.id === task.id && item.draft.provider === draft.provider,
      );
      if (!row) return setError(t("automation.noBackupTemplates"));
      if (row.shell !== catalog.shell)
        return setError(t("automation.otherShell"));
      setDraft({
        ...row.draft,
        sync_scope: draft.sync_scope,
        script_dir: draft.script_dir,
        workdir: draft.workdir,
        enabled: draft.enabled,
      });
      setInactivePrompt("");
    } catch (cause) {
      setError(getErrorMessage(cause, t("common.error")));
    } finally {
      pending.current = false;
      setBusy(false);
    }
  };
  const needsProject =
    !!task?.pending_project &&
    (!draft.workdir?.trim() || draft.workdir === task.definition?.workdir);
  const submit = async () => {
    if (pending.current || picker !== null || !launchValid || needsProject)
      return;
    pending.current = true;
    setBusy(true);
    setError(null);
    try {
      await onSave({
        ...draft,
        ...(managed && !task ? { sync_scope: scope } : {}),
        name: draft.name.trim(),
        description: draft.description?.trim() || undefined,
        workdir: draft.workdir?.trim() || null,
        script_dir: draft.script_dir?.trim() || null,
      });
    } catch (cause) {
      setError(
        getErrorMessage(cause, "").includes("Task files must total at most")
          ? t("automation.taskFilesTooLarge")
          : getErrorMessage(cause, "").includes(
                "Wait for the current run to finish",
              )
            ? t("automation.waitToSave")
            : getErrorMessage(cause, t("automation.saveFailed")),
      );
    } finally {
      pending.current = false;
      setBusy(false);
    }
  };
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm">
      <form
        ref={panel}
        role="dialog"
        aria-modal="true"
        aria-labelledby="automation-editor-title"
        onSubmit={(event) => {
          event.preventDefault();
          void submit();
        }}
        className="flex max-h-[calc(100vh/var(--app-scale)_-_2rem)] w-full max-w-[1400px] flex-col overflow-hidden rounded-xl border border-border bg-background shadow-2xl"
      >
        <header className="flex shrink-0 items-center justify-between gap-3 border-b border-border-subtle px-6 py-4">
          <h2
            id="automation-editor-title"
            className="text-lg font-semibold text-primary"
          >
            {t(
              task
                ? "automation.edit"
                : initialDraft
                  ? "automation.copy"
                  : restoreBackup
                    ? "automation.restoreBackup"
                    : "automation.create",
            )}
          </h2>
          <div className="flex items-center gap-3">
            {task?.is_package && scope !== "local" && !picker && (
              <button
                type="button"
                className="app-button-secondary"
                disabled={
                  busy || draft !== originalDraft.current || !!inactivePrompt
                }
                onClick={() => void loadSynced()}
              >
                {t("automation.loadSynced")}
              </button>
            )}
            {!task && !picker && (
              <button
                type="button"
                disabled={busy}
                onClick={discover}
                className="app-button-secondary focus-visible:ring-2 focus-visible:ring-accent"
              >
                <Sparkles className="h-4 w-4" />
                {t("automation.fromDiscovery")}
              </button>
            )}
            <button
              type="button"
              disabled={busy}
              onClick={onClose}
              className="app-button-ghost rounded-md hover:bg-surface-hover disabled:cursor-not-allowed disabled:opacity-40 focus-visible:ring-2 focus-visible:ring-accent p-1.5"
              aria-label={t("common.close")}
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </header>
        {picker ? (
          <AutomationTemplatePicker
            source={picker}
            hermesInstalled={hermesInstalled}
            onBack={onClose}
            onChoose={(value) => {
              setDraft({ ...value, sync_scope: "backup" });
              setError(null);
              setPicker(null);
            }}
          />
        ) : (
          <div className="grid min-h-0 overflow-y-auto md:grid-cols-[minmax(0,1fr)_320px]">
            <div className="flex min-w-0 flex-col gap-5 p-6 md:p-8">
              {initialDraft && (
                <p className="text-sm leading-6 text-muted">
                  {t("automation.copyHelp")}
                </p>
              )}
              <label className="space-y-2">
                <span className="sr-only">{t("automation.columns.name")}</span>
                <input
                  ref={name}
                  required
                  maxLength={200}
                  value={draft.name}
                  onChange={(e) => update({ name: e.target.value })}
                  placeholder={t("automation.namePlaceholder")}
                  aria-label={t("automation.columns.name")}
                  disabled={busy}
                  className="w-full border-0 bg-transparent text-2xl font-semibold tracking-tight text-primary outline-none placeholder:text-faint focus-visible:ring-2 focus-visible:ring-accent"
                />
              </label>
              <label className="-mt-3 block">
                <span className="sr-only">
                  {t("automation.descriptionLabel")}
                </span>
                <input
                  maxLength={1000}
                  value={draft.description ?? ""}
                  onChange={(e) => update({ description: e.target.value })}
                  placeholder={t("automation.descriptionPlaceholder")}
                  aria-label={t("automation.descriptionLabel")}
                  disabled={busy}
                  className="w-full border-0 bg-transparent text-sm leading-6 text-secondary outline-none placeholder:text-faint focus-visible:ring-2 focus-visible:ring-accent"
                />
              </label>
              <AutomationTaskContent
                draft={draft}
                scriptDirectory={
                  task?.definition?.script_dir ?? task?.definition?.workdir
                }
                busy={busy || selectingAgent}
                inactivePrompt={inactivePrompt}
                onChange={update}
              />
            </div>
            <fieldset
              disabled={busy}
              className="min-w-0 space-y-6 border-t border-border-subtle bg-bg-secondary p-6 md:border-l md:border-t-0"
            >
              <AutomationAdminNotice required={task?.requires_admin} />
              <AutomationAgentField
                draft={draft}
                disabled={busy || externalNative}
                providerLocked={!!task}
                savedLegacyConfig={savedLegacyConfig}
                onLaunchValidityChange={setLaunchValid}
                onOpenAgentSettings={openAgentSettings}
                onPendingChange={setSelectingAgent}
                onInactivePromptChange={setInactivePrompt}
                onChange={update}
              />
              {draft.files?.some(
                (file) =>
                  file.path === "network-reset/setup.sh" ||
                  file.path === "scripts/setup.sh",
              ) && (
                <p className="rounded-lg border border-border-subtle bg-surface p-3 text-xs leading-6 text-secondary">
                  {t("automation.networkSetupHelp")}
                </p>
              )}
              {!externalNative && (
                <AutomationVersionField draft={draft} onChange={update} />
              )}
              {needsProject && (
                <p role="status" className="text-xs text-warning">
                  {t("automation.pendingProjectHelp", {
                    name: task?.pending_project,
                  })}
                </p>
              )}
              <AutomationProjectField
                value={draft.workdir}
                disabled={busy}
                onChange={(workdir) => update({ workdir })}
              />
              {draft.provider === "system" &&
                (!externalNative || scriptDir) && (
                  <AutomationWorkdirField
                    kind="scriptDir"
                    value={scriptDir}
                    readOnly={externalNative || !task || !!task.is_package}
                    helpText={
                      externalNative
                        ? t("automation.externalScriptDirHelp")
                        : undefined
                    }
                    disabled={busy}
                    onChange={(script_dir) => update({ script_dir })}
                  />
                )}
              {managed && (
                <div className="space-y-2">
                  <label className="block space-y-2">
                    <span className="text-xs font-medium text-muted">
                      {t("automation.syncScope.label")}
                    </span>
                    <ThemedSelect
                      aria-label={t("automation.syncScope.label")}
                      value={scope}
                      disabled={busy}
                      onChange={(e) =>
                        update({
                          sync_scope: e.target.value as AutomationSyncScope,
                        })
                      }
                      className="app-input w-full"
                    >
                      {(["backup", "local", "shared"] as const).map((value) => (
                        <option key={value} value={value}>
                          {t(`automation.syncScope.${value}`)}
                        </option>
                      ))}
                    </ThemedSelect>
                  </label>
                  <p className="text-xs leading-5 text-muted">
                    {t(`automation.syncScope.${scope}Help`)}
                  </p>
                  {task &&
                    scope !== (task.definition?.sync_scope ?? "shared") &&
                    (task.definition?.sync_scope ?? "shared") === "shared" && (
                      <p className="text-xs leading-5 text-secondary">
                        {t("automation.syncScope.stopSharing")}
                      </p>
                    )}
                </div>
              )}
              <AutomationScheduleInput
                schedule={schedule}
                provider={draft.provider}
                allowManual={!externalNative}
                onChange={(schedule) => update({ schedule })}
              />
              <div className="flex items-center justify-between gap-3 text-xs text-secondary">
                <span>{t("automation.enableSchedule")}</span>
                <ToggleSwitch
                  checked={draft.enabled}
                  disabled={busy || schedule.kind === "manual"}
                  title={t("automation.enableSchedule")}
                  onChange={() => update({ enabled: !draft.enabled })}
                />
              </div>
              {task?.status === "running" && (
                <p role="status" className="text-xs leading-6 text-muted">
                  {t("automation.editRunning")}
                </p>
              )}
              <p className="text-xs leading-6 text-muted">
                {t(
                  herdrConfig
                    ? "automation.herdrScheduleHelp"
                    : "automation.nativeHelp",
                )}
              </p>
              {!externalNative && (!task || task.is_package) && (
                <AutomationActionsEditor
                  draft={draft}
                  disabled={busy}
                  onChange={update}
                />
              )}
            </fieldset>
          </div>
        )}
        <footer className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-t border-border-subtle px-6 py-4">
          <div className="min-w-0 flex-1 text-xs leading-6 text-muted">
            {error ? (
              <p role="alert" className="break-words text-danger">
                {error}
              </p>
            ) : (
              t(
                restoreBackup
                  ? "automation.pausedSaveHint"
                  : schedule.kind === "manual"
                    ? "automation.manualSaveHint"
                    : !draft.enabled
                      ? "automation.pausedSaveHint"
                      : "automation.saveHint",
              )
            )}
          </div>
          <div className="flex shrink-0 gap-2">
            <button
              type="button"
              disabled={busy}
              onClick={onClose}
              className="app-button-secondary focus-visible:ring-2 focus-visible:ring-accent"
            >
              {t("common.cancel")}
            </button>
            <button
              type="submit"
              disabled={
                busy ||
                needsProject ||
                !launchValid ||
                selectingAgent ||
                picker !== null ||
                !draft.name.trim() ||
                !draft.content.trim() ||
                invalidPrompts ||
                invalidAutomationActions(draft)
              }
              className="app-button-primary focus-visible:ring-2 focus-visible:ring-accent"
            >
              {busy && <Loader2 className="h-4 w-4 animate-spin" />}
              {t(task ? "common.save" : "automation.createAction")}
            </button>
          </div>
        </footer>
      </form>
      <ConfirmDialog
        open={leavingForDiscovery}
        title={t("automation.leaveForDiscoveryTitle")}
        message={t("automation.leaveForDiscoveryMessage")}
        confirmLabel={t("automation.fromDiscovery")}
        tone="warning"
        onClose={() => setLeavingForDiscovery(false)}
        onConfirm={async () => openDiscovery()}
      />
    </div>
  );
}
