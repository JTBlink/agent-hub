import type { PaneControl } from "./terminal/terminalPaneTypes";
import type { AgentSidebarRequest } from "../lib/agentSidebarContext";
import { lazy, Suspense, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import type { useAgentSidebarTerminal } from "../hooks/useAgentSidebarTerminal";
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
  emptyMessage,
  guide,
}: {
  id: string;
  visible: boolean;
  terminal: ReturnType<typeof useAgentSidebarTerminal>;
  emptyMessage: string;
  guide?: AgentSidebarRequest["terminalGuide"];
}) {
  const { t } = useTranslation();
  const { tab, target, attachment } = terminal;
  const [pane, setPane] = useState<PaneControl | null>(null);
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
  const terminalVisible = active && visible && terminal.matches;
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
                setPane(control);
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
      )}
      {!terminal.matches && (
        <div className="flex flex-1 items-center justify-center p-3">
          <p className="text-xs text-muted">{emptyMessage}</p>
        </div>
      )}
    </SegmentedTabPanel>
  );
}
