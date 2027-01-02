import type { PaneControl } from "./terminal/terminalPaneTypes";
import type { AgentSidebarRequest } from "../lib/agentSidebarContext";
import { lazy, Suspense, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import type { useAgentSidebarTerminal } from "../hooks/useAgentSidebarTerminal";
import { useConversationView } from "./terminal/usePaneChat";
import { SegmentedTabPanel } from "./SegmentedTabs";

const TerminalPane = lazy(() =>
  import("./terminal/TerminalPane").then(({ TerminalPane }) => ({
    default: TerminalPane,
  })),
);

export function AgentSidebarTerminal({
  id,
  visible,
  terminal,
  projectName,
  emptyMessage,
  guide,
}: {
  id: string;
  visible: boolean;
  terminal: ReturnType<typeof useAgentSidebarTerminal>;
  projectName?: string;
  emptyMessage: string;
  guide?: AgentSidebarRequest["terminalGuide"];
}) {
  const { t } = useTranslation();
  const { tab, target, attachment } = terminal;
  const [ready, setReady] = useState<{
    key?: string;
    control: PaneControl | null;
  }>();
  const pane =
    ready && ready.key === terminal.paneKey && !terminal.finished
      ? ready.control
      : null;
  const core = pane?.coreTerminal;
  const chat = useConversationView({
    pane: pane?.sessionId,
    scope: terminal.paneKey,
    target:
      attachment?.target ??
      pane?.herdrTarget ??
      (core?.workspace_id
        ? {
            ...core,
            workspace_id: core.workspace_id,
            revision: 0,
            agent_session: null,
          }
        : undefined),
    tool: target?.agent,
    project:
      target && projectName
        ? { id: target.projectId, name: projectName, path: target.path }
        : undefined,
    getControl: () => pane,
    retained: (client) => client === pane?.sessionId,
  });
  const launch = useMemo(
    () =>
      target && !attachment
        ? ({
            kind: "agent",
            agent: target.agent,
            sidebar_agent: true,
            ...(terminal.initialPrompt && { prompt: terminal.initialPrompt }),
          } as const)
        : undefined,
    [target, attachment, terminal.initialPrompt],
  );
  const active = tab === "terminal";
  const shown = active && visible && terminal.matches;
  const terminalVisible = shown && !chat?.content;
  return (
    <SegmentedTabPanel
      id={id}
      tab="terminal"
      active={active}
      className={active ? "flex min-h-0 flex-1 flex-col" : "hidden"}
    >
      {target && (
        <div
          className={
            terminal.matches ? "flex min-h-0 flex-1 flex-col" : "hidden"
          }
        >
          {chat && (
            <div className="flex shrink-0 justify-end p-1">{chat.modes}</div>
          )}
          {chat && (
            <SegmentedTabPanel
              id={chat.id}
              tab="chat"
              active={!!chat.content}
              className={chat.content ? "flex min-h-0 flex-1" : "hidden"}
            >
              {shown && chat.content}
            </SegmentedTabPanel>
          )}
          <div
            role={chat ? "tabpanel" : undefined}
            id={chat && chat.id + "-terminal-panel"}
            aria-labelledby={chat && chat.id + "-terminal-tab"}
            className={
              chat?.content ? "hidden" : "flex min-h-0 min-w-0 flex-1 flex-col"
            }
          >
            {guide && !terminal.finished && (
              <button
                type="button"
                className="app-button-ghost m-1 self-start text-xs"
                title={guide.prompt}
                disabled={!pane?.pasteText}
                onClick={() => {
                  pane?.pasteText?.(guide.prompt + " ");
                  pane?.focus();
                }}
              >
                {guide.label}
              </button>
            )}
            <Suspense
              fallback={
                <p className="p-3 text-xs text-muted">{t("common.loading")}</p>
              }
            >
              <TerminalPane
                trace={{ source: "sidebar" }}
                key={terminal.paneKey}
                projectId={attachment?.project_id ?? target.projectId}
                worktreePath={attachment?.path ?? target.path}
                quickLaunch={launch}
                herdrTarget={attachment?.target}
                active={terminalVisible}
                visible={terminalVisible}
                onReady={(control) => {
                  setReady({ key: terminal.paneKey, control });
                  terminal.onReady(control);
                }}
                onExit={terminal.finish}
                onStartError={terminal.finish}
              />
              {terminal.finished && (
                <button
                  type="button"
                  className="app-button-secondary m-2 self-start"
                  onClick={terminal.restart}
                >
                  {t(
                    terminal.retryAttachment
                      ? "common.retry"
                      : "agentSidebar.restartAgent",
                  )}
                </button>
              )}
            </Suspense>
          </div>
        </div>
      )}
      {!terminal.matches && (
        <div className="flex flex-1 items-center justify-center p-3">
          <p className="text-xs text-muted">{emptyMessage}</p>
        </div>
      )}
    </SegmentedTabPanel>
  );
}
