import { useContext, useEffect, useRef, useState } from "react";
import {
  Bot,
  FolderOpen,
  ImagePlus,
  LoaderCircle,
  PanelsTopLeft,
  Plus,
  Trash2,
} from "lucide-react";
import { useTranslation } from "react-i18next";
import { useLocation } from "react-router-dom";
import type { AgentSidebarRequest } from "../lib/agentSidebarContext";
import { DELIVERY_IMAGE_TYPES } from "../lib/deliveryImages";
import { AgentSidebarContext } from "../hooks/useAgentSidebar";
import { useAgentSidebarTerminal } from "../hooks/useAgentSidebarTerminal";
import {
  useAgentSidebarComposer,
  type AgentSidebarNote,
} from "../hooks/useAgentSidebarComposer";
import type { Project, ToolInfo } from "../lib/tauri";
import { herdrAgents } from "../lib/terminalAgents";
import { worktreeDirectoryName } from "../lib/worktreeApi";
import { AgentIcon } from "./AgentIcon";
import { AgentSelect } from "./AgentSelect";
import {
  AgentDeliveryCard,
  AgentDeliveryFooter,
  AgentDeliveryOpenTerminal,
  AgentDeliverySend,
} from "./AgentDeliveryFooter";
import { AgentContextCard } from "./AgentContextCard";
import { AgentContextChip } from "./AgentContextChip";
import { AgentSidebarActions } from "./AgentSidebarActions";
import { AgentSidebarFrame, AgentSidebarPanel } from "./AgentSidebarFrame";
import { AgentSidebarNoteEditor } from "./AgentSidebarNoteEditor";
import { AgentSidebarPromptInput } from "./AgentSidebarPromptInput";
import { AgentSidebarTerminal } from "./AgentSidebarTerminal";
import { CardActionMenu } from "./CardActionMenu";
import { SegmentedTabPanel, SegmentedTabs } from "./SegmentedTabs";
import { ThemedSelect } from "./ThemedSelect";
import "./AgentSidebar.css";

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
  const imageInput = useRef<HTMLInputElement>(null);
  const [editingNote, setEditingNote] = useState<AgentSidebarNote>();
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
    canCompose,
    promptTooLong,
    error,
    result,
    images,
    terminalTarget,
    submit,
  } = useAgentSidebarComposer(
    request,
    projects,
    tools,
    visible,
    onBusyChange,
    onContextChange,
    sidebar?.conversations,
  );
  const terminal = useAgentSidebarTerminal(terminalTarget, result, busy);
  const { tab } = terminal;
  const actionsActive = tab === "actions";
  if (
    !actionsActive &&
    terminal.target &&
    selected &&
    selected.id !== terminal.target.agent
  )
    terminal.selectTab("actions");
  const terminalAgent = actionsActive
    ? selected
    : (herdrAgents.find(({ id }) => id === terminal.target?.agent) ?? selected);
  const canSend =
    canCompose && (terminal.direct ? !!terminal.session : core === "ready");
  useEffect(() => {
    if (visible && actionsActive)
      (composer.current?.disabled ? heading : composer).current?.focus();
  }, [visible, actionsActive]);
  const hasContext =
    sections.length > 0 ||
    images.items.length > 0 ||
    !!attachment ||
    contextLoading ||
    !!contextError;
  const clearLabel = t("agentSidebar.clearContext");
  const captureLabel = t("agentSidebar.captureContext");
  const sidebarLabel = t("agentSidebar.title");
  const workspaceLabel = t("agentSidebar.workspace");
  const removeContextSection = (sectionId: string) => {
    removeSection(sectionId);
    if (editingNote?.id === sectionId) setEditingNote(undefined);
    composer.current?.focus();
  };
  const removeContextAttachment = () => {
    removeAttachment();
    composer.current?.focus();
  };

  const actionsPanel = (
    <SegmentedTabPanel
      id={id}
      tab="actions"
      active={actionsActive}
      className={actionsActive ? "flex min-h-0 flex-1 flex-col" : "hidden"}
    >
      <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-3">
        {sections.map((section) => {
          const note = notes.find(({ id }) => id === section.id);
          return (
            <AgentContextCard
              key={section.id}
              className="agent-sidebar-context-card"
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
            className="app-button-ghost rounded-md px-2 text-xs text-secondary"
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
            className="agent-sidebar-context-card"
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
      {(result || terminal.direct) && (
        <AgentDeliveryOpenTerminal
          command={result?.launchCommand}
          onOpen={() => terminal.selectTab("terminal")}
        />
      )}
      <form
        className="shrink-0 space-y-2 px-3 pb-3 pt-2"
        aria-busy={busy}
        onSubmit={(event) => {
          event.preventDefault();
          if (canSend && !editingNote) void submit(terminal.session);
        }}
      >
        <AgentDeliveryCard className="agent-sidebar-composer">
          {hasContext && (
            <div className="flex items-start gap-2 px-3 pt-2.5">
              <div className="flex max-h-16 min-w-0 flex-1 flex-wrap items-center gap-1.5 overflow-y-auto">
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
                {images.items.map(({ id, name, png }) => (
                  <AgentContextChip
                    key={id}
                    title={name}
                    thumbnail={`data:image/png;base64,${png}`}
                    disabled={locked}
                    onRemove={() => {
                      images.remove(id);
                      composer.current?.focus();
                    }}
                  />
                ))}
              </div>
              <button
                type="button"
                className="app-button-ghost h-6 w-6 shrink-0 rounded-md p-0 hover:text-danger"
                aria-label={clearLabel}
                title={clearLabel}
                disabled={locked || images.loading}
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
          <AgentSidebarPromptInput
            inputRef={composer}
            visible={visible}
            agent={selected?.toolKey}
            projectId={project?.id}
            worktreePath={path}
            aria-label={t("agentSidebar.instructions")}
            value={instruction}
            placeholder={t("agentSidebar.placeholder")}
            disabled={locked}
            onChange={setInstruction}
            onPaste={(event) => {
              const clipboard = event.clipboardData;
              const files = Array.from(clipboard.files).filter(({ type }) =>
                type.startsWith("image/"),
              );
              if (!files.length) {
                for (const item of clipboard.items) {
                  if (!item.type.startsWith("image/")) continue;
                  const file = item.getAsFile();
                  if (file) files.push(file);
                }
              }
              if (!files.length) return;
              event.preventDefault();
              void images.add(files, "clipboard");
            }}
            onKeyDown={(event) => {
              if (
                event.key !== "Enter" ||
                event.shiftKey ||
                event.altKey ||
                event.ctrlKey ||
                event.metaKey ||
                event.nativeEvent.isComposing ||
                event.nativeEvent.keyCode === 229
              ) {
                return;
              }
              event.preventDefault();
              if (!event.repeat && canSend && !editingNote) {
                event.currentTarget.form?.requestSubmit();
              }
            }}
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
                    {prompt ||
                      (!images.items.length && t("agentSidebar.previewEmpty"))}
                  </pre>
                  {images.items.length > 0 && (
                    <ul className="mt-1 list-disc space-y-1 break-all pl-4 text-secondary">
                      {images.items.map(({ id, name }) => (
                        <li key={id}>{name}</li>
                      ))}
                    </ul>
                  )}
                </>
              )
            }
          >
            <div className="flex min-w-0 flex-[1_1_7rem] items-center gap-1">
              <input
                ref={imageInput}
                type="file"
                accept={DELIVERY_IMAGE_TYPES}
                multiple
                hidden
                disabled={locked || images.loading}
                onChange={(event) => {
                  const files = Array.from(event.currentTarget.files ?? []);
                  event.currentTarget.value = "";
                  composer.current?.focus();
                  void images.add(files);
                }}
              />
              <CardActionMenu
                label={t("agentSidebar.addContext")}
                align="start"
                triggerClassName="h-8 w-8 rounded-md"
                triggerIcon={
                  images.loading ? (
                    <LoaderCircle
                      size={15}
                      className="motion-safe:animate-spin"
                      aria-hidden="true"
                    />
                  ) : (
                    <Plus size={15} aria-hidden="true" />
                  )
                }
                disabled={locked}
                actions={[
                  {
                    key: "images",
                    label: t(
                      images.loading
                        ? "agentSidebar.loadingImages"
                        : "agentSidebar.addImages",
                    ),
                    icon: <ImagePlus size={14} aria-hidden="true" />,
                    disabled: locked || images.loading,
                    onSelect: () => imageInput.current?.click(),
                  },
                  ...(canCaptureContext
                    ? [
                        {
                          key: "context",
                          label: captureLabel,
                          disabled: locked || contextLoading,
                          onSelect: () =>
                            captureContext(sidebar?.readContext(key) ?? null),
                        },
                      ]
                    : []),
                ]}
              />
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
                  className="h-8 w-full min-w-0 rounded-md border-transparent bg-transparent px-1.5 py-0 text-xs text-secondary hover:bg-surface-hover"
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
            <div className="agent-delivery-actions">
              <AgentSelect
                agents={agents}
                value={selected?.id ?? ""}
                onChange={onAgentChange}
                label={t("agentSidebar.agent")}
                disabled={locked || !agents.length}
                className="agent-delivery-agent"
              />
              <AgentDeliverySend
                busy={busy}
                disabled={!canSend || !!editingNote}
                enterToSend
              />
            </div>
          </AgentDeliveryFooter>
        </AgentDeliveryCard>
        {core === "unavailable" && !terminal.direct && (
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
        {images.error && (
          <p role="alert" className="text-xs text-danger">
            {images.error}
          </p>
        )}
        {(error || result?.warning) && (
          <p role="alert" className="break-words text-xs text-danger">
            {error || result?.warning}
          </p>
        )}
      </form>
    </SegmentedTabPanel>
  );
  const panel = (
    <AgentSidebarPanel
      id={id}
      title={sidebarLabel}
      headingRef={heading}
      tabs={
        <SegmentedTabs
          id={id}
          label={sidebarLabel}
          tabs={[
            {
              id: "actions",
              label: t("agentSidebar.taskCardsTab"),
              icon: (
                <PanelsTopLeft
                  size={14}
                  className="agent-sidebar-task-icon"
                  aria-hidden="true"
                />
              ),
            },
            {
              id: "terminal",
              label: t("agentSidebar.agent"),
              icon: terminalAgent ? (
                <AgentIcon
                  agentKey={terminalAgent.toolKey}
                  displayName={terminalAgent.label}
                  className="size-3.5 rounded-sm border-0 bg-transparent"
                />
              ) : (
                <Bot size={14} aria-hidden="true" />
              ),
            },
          ]}
          selected={tab}
          onSelect={terminal.selectTab}
          manualActivation
          className="agent-sidebar-tabs"
          buttonClassName="agent-sidebar-tab"
          labelClassName="agent-sidebar-tab-label"
        />
      }
      actions={
        <AgentSidebarActions
          busy={busy}
          prompt={prompt}
          contextLoading={contextLoading}
          onTaskLaunch={
            sidebar?.taskLaunchAvailable ? sidebar.resumeTaskLaunch : undefined
          }
          onNewRequest={onNewRequest}
          onClose={onClose}
        />
      }
    >
      {actionsPanel}
      <AgentSidebarTerminal
        id={id}
        visible={visible}
        terminal={terminal}
        emptyMessage={t(
          project ? "herdr.noInstalledAgents" : "agentSidebar.noProject",
        )}
      />
    </AgentSidebarPanel>
  );
  return (
    <AgentSidebarFrame id={id} hidden={!visible}>
      {panel}
    </AgentSidebarFrame>
  );
}
