import { useContext, useEffect, useRef, useState } from "react";
import {
  FolderOpen,
  Plus,
  Send,
  SquareTerminal,
  Trash2,
  X,
} from "lucide-react";
import { useTranslation } from "react-i18next";
import { useLocation } from "react-router-dom";
import type { AgentSidebarRequest } from "../lib/agentSidebarContext";
import { AgentSidebarContext } from "../hooks/useAgentSidebar";
import {
  useAgentSidebarComposer,
  type AgentSidebarNote,
} from "../hooks/useAgentSidebarComposer";
import type { Project, ToolInfo } from "../lib/tauri";
import { worktreeDirectoryName } from "../lib/worktreeApi";
import { formatPosixArgv } from "../lib/shellCommand";
import { AgentSelect } from "./AgentSelect";
import { AgentDeliveryFooter } from "./AgentDeliveryFooter";
import { AgentContextCard } from "./AgentContextCard";
import { AgentContextChip } from "./AgentContextChip";
import { CopyTextButton } from "./CopyTextButton";
import { HelpTooltip } from "./HelpTooltip";
import { AgentSidebarFrame } from "./AgentSidebarFrame";
import { AgentSidebarModeSwitch } from "./AgentSidebarModeSwitch";
import { AgentSidebarNoteEditor } from "./AgentSidebarNoteEditor";
import { ThemedSelect } from "./ThemedSelect";

export function AgentSidebar({
  id,
  visible,
  request,
  projects,
  tools,
  onClose,
  onBusyChange,
  onNewRequest,
  onContextChange,
}: {
  id: string;
  visible: boolean;
  request: AgentSidebarRequest;
  projects: readonly Project[];
  tools: readonly ToolInfo[];
  onClose: () => void;
  onBusyChange: (busy: boolean) => void;
  onNewRequest: () => void;
  onContextChange: (request: AgentSidebarRequest) => void;
}) {
  const { t } = useTranslation();
  const sidebar = useContext(AgentSidebarContext);
  const { key } = useLocation();
  const canCaptureContext = sidebar?.hasContextSource(key) ?? false;
  const heading = useRef<HTMLHeadingElement>(null);
  const composer = useRef<HTMLTextAreaElement>(null);
  const [editingNote, setEditingNote] = useState<AgentSidebarNote>();
  useEffect(() => {
    if (visible) heading.current?.focus();
  }, [visible]);
  const {
    project,
    path,
    selectProject,
    agents,
    selected,
    onAgentChange,
    instruction,
    setInstruction,
    sections,
    notes,
    saveNote,
    prompt,
    contextLoading,
    contextError,
    retryContext,
    captureContext,
    clearContext,
    removeSection,
    removeAttachment,
    attachment,
    includeOutput,
    toggleOutput,
    output,
    outputLoading,
    outputError,
    core,
    busy,
    locked,
    canSend,
    promptTooLong,
    error,
    result,
    openWorkspace,
    submit,
  } = useAgentSidebarComposer(
    request,
    projects,
    tools,
    onBusyChange,
    onContextChange,
  );
  const hasContext =
    sections.length > 0 || !!attachment || contextLoading || !!contextError;
  const clearLabel = t("agentSidebar.clearContext");
  const captureLabel = t("agentSidebar.captureContext");
  const sidebarLabel = t("agentSidebar.title");
  const workspaceLabel = t("agentSidebar.workspace");
  const terminalLabel = t("agentSidebar.openTerminal");
  const removeContextSection = (sectionId: string) => {
    removeSection(sectionId);
    if (editingNote?.id === sectionId) setEditingNote(undefined);
    composer.current?.focus();
  };
  const removeContextAttachment = () => {
    removeAttachment();
    composer.current?.focus();
  };

  const panel = (
    <aside
      aria-labelledby={`${id}-title`}
      className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-md border border-border-subtle bg-bg-secondary max-[900px]:shadow-xl"
    >
      <header className="app-sidebar-header flex shrink-0 items-center gap-2 px-3 py-2">
        <h2
          id={`${id}-title`}
          ref={heading}
          tabIndex={-1}
          className="min-w-0 flex-1 text-sm font-semibold outline-none"
        >
          {sidebarLabel}
        </h2>
        <button
          type="button"
          className="app-button-ghost h-7 w-7 justify-center p-0"
          title={t("agentSidebar.newRequest")}
          aria-label={t("agentSidebar.newRequest")}
          disabled={busy}
          onClick={onNewRequest}
        >
          <Plus size={15} aria-hidden="true" />
        </button>
        <CopyTextButton
          text={prompt}
          label={t("agentSidebar.copy")}
          copiedMessage={t("agentSidebar.copied")}
          disabled={contextLoading}
          className="h-7 w-7 justify-center"
        />
        <button
          type="button"
          className="app-button-ghost h-7 w-7 justify-center p-0"
          aria-label={t("common.close")}
          onClick={onClose}
        >
          <X size={15} aria-hidden="true" />
        </button>
      </header>
      {sidebar?.taskLaunchAvailable && (
        <AgentSidebarModeSwitch
          mode="composer"
          disabled={busy}
          onTaskLaunch={sidebar.resumeTaskLaunch}
        />
      )}
      <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-3">
        {sections.map((section) => {
          const note = notes.find(({ id }) => id === section.id);
          return (
            <AgentContextCard
              key={section.id}
              title={section.title}
              fields={section.fields}
              disabled={locked}
              onRemove={() => removeContextSection(section.id)}
              onEdit={note && (() => setEditingNote(note))}
            >
              {section.items?.length ? (
                <ul className="list-disc space-y-1 pl-4">
                  {section.items.map(({ id, text }) => (
                    <li key={id} className="whitespace-pre-wrap">
                      {text}
                    </li>
                  ))}
                </ul>
              ) : null}
            </AgentContextCard>
          );
        })}
        {editingNote ? (
          <AgentSidebarNoteEditor
            key={editingNote.id}
            note={editingNote}
            disabled={locked}
            onCancel={() => setEditingNote(undefined)}
            onSave={(note) => {
              saveNote(note);
              setEditingNote(undefined);
              composer.current?.focus();
            }}
          />
        ) : (
          <button
            type="button"
            className="app-button-secondary text-xs"
            disabled={locked}
            onClick={() =>
              setEditingNote({ id: crypto.randomUUID(), title: "", text: "" })
            }
          >
            <Plus size={14} aria-hidden="true" />
            {t("agentSidebar.addContextCard")}
          </button>
        )}
        {contextLoading && (
          <p role="status" className="text-xs text-muted">
            {t("common.loading")}
          </p>
        )}
        {contextError && (
          <div className="flex flex-wrap items-center gap-2 text-xs text-danger">
            <p role="alert">
              {t("agentSidebar.contextFailed")} · {contextError}
            </p>
            <button
              type="button"
              className="underline"
              disabled={locked}
              onClick={retryContext}
            >
              {t("common.retry")}
            </button>
          </div>
        )}
        {attachment && (
          <AgentContextCard
            title={attachment.title}
            disabled={locked}
            onRemove={removeContextAttachment}
          >
            <label className="flex items-start gap-2 text-xs text-secondary">
              <input
                type="checkbox"
                className="mt-0.5 accent-accent"
                checked={includeOutput}
                disabled={locked}
                onChange={(event) => void toggleOutput(event.target.checked)}
              />
              {attachment.label}
            </label>
            {includeOutput && outputLoading && (
              <p role="status" className="text-xs text-muted">
                {t("common.loading")}
              </p>
            )}
            {includeOutput && outputError && (
              <p role="alert" className="text-xs text-danger">
                {outputError}
              </p>
            )}
            {includeOutput && output && (
              <pre className="max-h-48 overflow-auto whitespace-pre-wrap break-words rounded-md border border-border-subtle bg-bg-secondary p-2 text-xs text-secondary">
                {output}
              </pre>
            )}
          </AgentContextCard>
        )}
      </div>
      {result && (
        <HelpTooltip
          label={terminalLabel}
          triggerClassName="app-button-ghost mb-1 ml-3 h-6 shrink-0 self-start gap-1 px-1.5 py-0 text-xs"
          triggerContent={
            <>
              <SquareTerminal size={15} aria-hidden="true" />
              {terminalLabel}
            </>
          }
          onActivate={() => openWorkspace(result)}
        >
          <p className="font-medium">{t("agentSidebar.launchCommand")}</p>
          {result.launchCommand?.argv.length ? (
            <>
              <code className="block whitespace-pre-wrap break-all">
                {formatPosixArgv(result.launchCommand.argv)}
              </code>
              {result.launchCommand.prompt_omitted && (
                <p className="text-muted">
                  {t("agentSidebar.launchPromptOmitted")}
                </p>
              )}
            </>
          ) : (
            <p>{t("agentSidebar.launchCommandUnavailable")}</p>
          )}
        </HelpTooltip>
      )}
      <form
        className="shrink-0 space-y-2 border-t border-border-subtle p-3"
        aria-busy={busy}
        onSubmit={(event) => {
          event.preventDefault();
          if (!editingNote) void submit();
        }}
      >
        <div className="rounded-md border border-border bg-background focus-within:border-accent-border">
          {hasContext && (
            <div className="flex items-start gap-1 px-2 pt-2">
              <div className="flex max-h-16 min-w-0 flex-1 flex-wrap items-center gap-1 overflow-y-auto">
                {sections.map((section) => (
                  <AgentContextChip
                    key={section.id}
                    title={section.title}
                    disabled={locked}
                    onRemove={() => removeContextSection(section.id)}
                  />
                ))}
                {attachment && includeOutput && output && (
                  <AgentContextChip
                    title={attachment.title}
                    disabled={locked}
                    onRemove={removeContextAttachment}
                  />
                )}
              </div>
              <button
                type="button"
                className="app-button-ghost h-6 w-6 shrink-0 justify-center p-0"
                aria-label={clearLabel}
                title={clearLabel}
                disabled={locked}
                onClick={() => {
                  clearContext();
                  setEditingNote(undefined);
                  composer.current?.focus();
                }}
              >
                <Trash2 size={14} aria-hidden="true" />
              </button>
            </div>
          )}
          <textarea
            ref={composer}
            aria-label={t("agentSidebar.instructions")}
            className="block min-h-24 max-h-52 w-full resize-y bg-transparent px-2.5 py-2 text-xs leading-relaxed text-primary outline-none"
            value={instruction}
            placeholder={t("agentSidebar.placeholder")}
            disabled={locked}
            onChange={(event) => setInstruction(event.target.value)}
          />
          <AgentDeliveryFooter
            previewLabel={t("agentSidebar.previewRequest")}
            preview={
              contextLoading || (includeOutput && outputLoading) ? (
                <p role="status" className="text-muted">
                  {t("common.loading")}
                </p>
              ) : (
                <>
                  {(selected || path) && (
                    <dl className="mb-2 grid grid-cols-[auto_minmax(0,1fr)] gap-x-2 gap-y-1 text-muted">
                      {selected && (
                        <>
                          <dt>{t("agentSidebar.agent")}</dt>
                          <dd>{selected.label}</dd>
                        </>
                      )}
                      {path && (
                        <>
                          <dt>{t("agentSidebar.workspace")}</dt>
                          <dd className="break-all">{path}</dd>
                        </>
                      )}
                    </dl>
                  )}
                  <pre
                    aria-label={t("agentSidebar.previewContent")}
                    className="text-secondary"
                  >
                    {prompt || t("agentSidebar.previewEmpty")}
                  </pre>
                </>
              )
            }
          >
            <div className="flex min-w-0 flex-[1_1_7rem] items-center gap-1">
              {canCaptureContext && (
                <button
                  type="button"
                  className="app-button-ghost h-7 w-7 shrink-0 justify-center p-0"
                  aria-label={captureLabel}
                  title={captureLabel}
                  disabled={locked || contextLoading}
                  onClick={() =>
                    captureContext(sidebar?.readContext(key) ?? null)
                  }
                >
                  <Plus size={15} aria-hidden="true" />
                </button>
              )}
              <div className="min-w-0 flex-1">
                <ThemedSelect
                  aria-label={workspaceLabel}
                  title={path ?? workspaceLabel}
                  renderValue={(_, name) =>
                    path && path !== project?.path
                      ? `${name} · ${worktreeDirectoryName(path)}`
                      : name
                  }
                  leadingIcon={
                    <FolderOpen
                      size={13}
                      className="shrink-0 text-muted"
                      aria-hidden="true"
                    />
                  }
                  className="h-7 w-full min-w-0 border-transparent bg-transparent px-1.5 py-0 text-xs text-secondary hover:bg-surface-hover"
                  value={project?.id ?? ""}
                  disabled={locked || !projects.length}
                  onChange={(event) => selectProject(event.target.value)}
                >
                  <option value="">{t("agentSidebar.chooseWorkspace")}</option>
                  {projects.map((option) => (
                    <option key={option.id} value={option.id}>
                      {option.name}
                    </option>
                  ))}
                </ThemedSelect>
              </div>
            </div>
            <div className="ml-auto flex min-w-0 max-w-full flex-wrap items-center justify-end gap-1.5">
              <AgentSelect
                agents={agents}
                value={selected?.id ?? ""}
                onChange={onAgentChange}
                label={t("agentSidebar.agent")}
                disabled={locked || !agents.length}
                className="h-7 min-w-0 max-w-[9rem] px-2 py-0 text-xs"
              />
              <button
                type="submit"
                className="app-button-primary h-7 shrink-0 px-2 py-0 text-xs"
                disabled={!canSend || !!editingNote}
              >
                <Send size={14} aria-hidden="true" />
                {t(busy ? "agentSidebar.sending" : "agentSidebar.send")}
              </button>
            </div>
          </AgentDeliveryFooter>
        </div>
        {core === "unavailable" && (
          <p role="status" className="text-xs text-muted">
            {t("agentSidebar.coreRequired")}
          </p>
        )}
        {!projects.length && (
          <p className="text-xs text-muted">{t("agentSidebar.noProject")}</p>
        )}
        {!agents.length && (
          <p className="text-xs text-muted">{t("herdr.noInstalledAgents")}</p>
        )}
        {promptTooLong && (
          <p role="alert" className="text-xs text-danger">
            {t("agentSidebar.promptTooLong")}
          </p>
        )}
        {(error || result?.warning) && (
          <p role="alert" className="break-words text-xs text-danger">
            {error || result?.warning}
          </p>
        )}
      </form>
    </aside>
  );
  return (
    <AgentSidebarFrame id={id} hidden={!visible}>
      {panel}
    </AgentSidebarFrame>
  );
}
