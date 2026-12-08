import { useEffect, useRef } from "react";
import { Plus, ScanText, Send, X } from "lucide-react";
import { useTranslation } from "react-i18next";
import type { AgentSidebarRequest } from "../lib/agentSidebarContext";
import { useAgentSidebarComposer } from "../hooks/useAgentSidebarComposer";
import type { Project, ToolInfo } from "../lib/tauri";
import { AgentSelect } from "./AgentSelect";
import { AgentDeliveryFooter } from "./AgentDeliveryFooter";
import { CopyTextButton } from "./CopyTextButton";
import { ThemedSelect } from "./ThemedSelect";
import { cn } from "../utils";

export function AgentSidebar({
  id,
  visible,
  request,
  projects,
  tools,
  onClose,
  onBusyChange,
  onNewRequest,
  readCurrentContext,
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
  readCurrentContext: () => AgentSidebarRequest;
  onContextChange: (request: AgentSidebarRequest) => void;
}) {
  const { t } = useTranslation();
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (visible) heading.current?.focus();
  }, [visible]);
  const {
    project,
    path,
    setProjectId,
    agents,
    selected,
    onAgentChange,
    instruction,
    setInstruction,
    sections,
    prompt,
    contextLoading,
    contextError,
    retryContext,
    captureContext,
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

  return (
    <aside
      id={id}
      aria-labelledby={`${id}-title`}
      hidden={!visible}
      className={cn(
        "z-40 mr-1 flex min-h-0 w-[min(100%,25rem)] shrink-0 flex-col overflow-hidden rounded-md border border-border-subtle bg-bg-secondary max-[900px]:absolute max-[900px]:inset-y-0 max-[900px]:right-0 max-[900px]:shadow-xl",
        !visible && "hidden",
      )}
    >
      <header className="app-sidebar-header flex shrink-0 items-center gap-2 px-3 py-2">
        <h2
          id={`${id}-title`}
          ref={heading}
          tabIndex={-1}
          className="min-w-0 flex-1 text-sm font-semibold outline-none"
        >
          {t("agentSidebar.title")}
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
      <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-3">
        {sections.map((section) => (
          <section
            key={section.id}
            className="space-y-2 break-words rounded-md border border-border-subtle bg-background p-3 text-xs leading-relaxed text-secondary"
          >
            <h3 className="text-sm font-semibold text-primary">
              {section.title}
            </h3>
            {section.fields?.length ? (
              <dl className="space-y-1">
                {section.fields.map(({ label, value }) => (
                  <div key={label} className="flex flex-wrap gap-x-2">
                    <dt className="text-muted">{label}</dt>
                    <dd className="min-w-0 flex-1 whitespace-pre-wrap">
                      {value}
                    </dd>
                  </div>
                ))}
              </dl>
            ) : null}
            {section.items?.length ? (
              <ul className="list-disc space-y-1 pl-4">
                {section.items.map(({ id, text }) => (
                  <li key={id}>{text}</li>
                ))}
              </ul>
            ) : null}
          </section>
        ))}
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
        )}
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
          <pre className="max-h-48 overflow-auto whitespace-pre-wrap break-words rounded-md border border-border-subtle bg-background p-2 text-xs text-secondary">
            {output}
          </pre>
        )}
      </div>
      <form
        className="shrink-0 space-y-2 border-t border-border-subtle p-3"
        aria-busy={busy}
        onSubmit={(event) => {
          event.preventDefault();
          void submit();
        }}
      >
        <label className="block space-y-1 text-xs text-muted">
          <span>{t("agentSidebar.workspace")}</span>
          <ThemedSelect
            className="w-full"
            value={project?.id ?? ""}
            disabled={locked || !projects.length}
            onChange={(event) => setProjectId(event.target.value)}
          >
            <option value="">{t("agentSidebar.chooseWorkspace")}</option>
            {projects.map((option) => (
              <option key={option.id} value={option.id}>
                {option.name}
              </option>
            ))}
          </ThemedSelect>
        </label>
        {project && path !== project.path && (
          <p className="truncate text-xs text-muted" title={path}>
            {path}
          </p>
        )}
        <div className="rounded-md border border-border bg-background focus-within:border-accent-border">
          <div className="flex flex-wrap items-center gap-1 border-b border-border-subtle px-2 py-1">
            <button
              type="button"
              className="app-button-ghost min-h-8 px-2 text-xs"
              disabled={locked}
              onClick={() => captureContext(readCurrentContext())}
            >
              <ScanText size={14} aria-hidden="true" />
              {t("agentSidebar.captureContext")}
            </button>
            {sections[0] && (
              <span
                className="min-w-0 max-w-full truncate rounded border border-border-subtle px-2 py-1 text-xs text-muted"
                title={sections[0].title}
              >
                {sections[0].title}
              </span>
            )}
          </div>
          <textarea
            aria-label={t("agentSidebar.instructions")}
            className="block min-h-20 max-h-36 w-full resize-y bg-transparent p-3 text-sm text-primary outline-none"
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
            <AgentSelect
              agents={agents}
              value={selected?.id ?? ""}
              onChange={onAgentChange}
              label={t("agentSidebar.agent")}
              disabled={locked || !agents.length}
            />
            <button
              type="submit"
              className="app-button-primary ml-auto"
              disabled={!canSend}
            >
              <Send size={14} aria-hidden="true" />
              {t(busy ? "agentSidebar.sending" : "agentSidebar.send")}
            </button>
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
        {result && (
          <div className="flex flex-wrap items-center gap-2">
            {!result.warning && (
              <span role="status" className="text-xs text-muted">
                {t("agentSidebar.sent")}
              </span>
            )}
            <button
              type="button"
              className="app-button-secondary"
              onClick={() => openWorkspace(result)}
            >
              {t("agentSidebar.openTerminal")}
            </button>
          </div>
        )}
      </form>
    </aside>
  );
}
