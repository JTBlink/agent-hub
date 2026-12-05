import type { ReactNode } from "react";
import { LoaderCircle, TerminalSquare } from "lucide-react";
import { TabCloseButton } from "../TabCloseButton";
import { AgentIcon } from "../AgentIcon";
import { useTranslation } from "react-i18next";
import type { Project } from "../../lib/tauri";
import type { TerminalTab } from "../../lib/terminalLayout";
import { cn } from "../../utils";
import { herdrAgentLabel, herdrAgents } from "@app/herdr";
import { terminalTabName } from "../../lib/terminalTabName";
import { TerminalTabButton } from "./TerminalTabButton";
import { TerminalProgramIcon } from "./TerminalProgramIcon";

// Match the shared status precedence used by the Herdr App tab strip.
const agentStates = ["blocked", "done", "working", "idle"] as const;

function tabAgentStatus(tab: TerminalTab) {
  const statuses = tab.panes.flatMap((pane) => {
    const status = tab.corePaneAppearance?.[pane]?.status;
    return status ? [status] : [];
  });
  return agentStates.find((state) => statuses.includes(state));
}

function TabAgentStatus({
  state,
}: {
  state: ReturnType<typeof tabAgentStatus>;
}) {
  const { t } = useTranslation();
  if (!state || state === "idle") return null;
  const label = t(`herdr.states.${state}`);
  return (
    <span
      className="inline-flex shrink-0 items-center"
      role="img"
      title={label}
      aria-label={label}
    >
      {state === "working" ? (
        <LoaderCircle
          size={12}
          className="text-accent-light motion-safe:animate-spin"
          aria-hidden
        />
      ) : (
        <span
          className={cn(
            "size-1.5 rounded-full",
            state === "blocked" ? "bg-warning" : "bg-success",
          )}
        />
      )}
    </span>
  );
}

function activePaneIcon(tab: TerminalTab) {
  const active = tab.corePaneAppearance?.[tab.activePane];
  const agent = active ? active.agent : tab.agent;
  const terminal = (
    <TerminalSquare size={13} className="shrink-0" aria-hidden />
  );
  if (agent) {
    const known = herdrAgents.find((value) => value.id === agent);
    return (
      <AgentIcon
        agentKey={known?.toolKey ?? agent.replaceAll("-", "_")}
        displayName={known?.label ?? agent}
        className="size-4 rounded-none border-0 bg-transparent"
        fallback={terminal}
      />
    );
  }
  return active?.program ? (
    <TerminalProgramIcon program={active.program} />
  ) : (
    terminal
  );
}

export function TerminalTabs({
  tabs,
  projects,
  activeId,
  scoped,
  onSelect,
  onClose,
  canClose,
  onNew,
  onRename,
  children,
}: {
  children?: ReactNode;
  tabs: TerminalTab[];
  projects: Project[];
  activeId: string;
  scoped: boolean;
  onSelect: (tab: TerminalTab) => void;
  onClose?: (tab: TerminalTab) => void;
  canClose?: (tab: TerminalTab) => boolean;
  onNew?: (tab: TerminalTab) => void;
  onRename?: (tab: TerminalTab, name: string) => void;
}) {
  const { t } = useTranslation();
  return (
    <div
      role="tablist"
      aria-label={t("terminal.sessions")}
      className="flex h-full min-w-0 flex-1 overflow-x-auto"
    >
      {tabs.map((tab, index) => {
        const status = tabAgentStatus(tab);
        const close =
          onClose && (canClose?.(tab) ?? true) ? () => onClose(tab) : undefined;
        const project = projects.find(
          (project) => project.id === tab.projectId,
        );
        return (
          <div
            key={tab.id}
            className={cn(
              "flex h-full shrink-0 items-center border-b-2",
              tab.id === activeId
                ? "border-accent text-primary"
                : "border-transparent text-muted",
            )}
          >
            <TerminalTabButton
              name={
                terminalTabName(tab) ??
                (tab.agent && tab.launchSchemeName
                  ? `${herdrAgentLabel(tab.agent)} · ${tab.launchSchemeName}`
                  : undefined) ??
                `${(tab.agent ? herdrAgentLabel(tab.agent) : scoped ? t("terminal.title") : project?.name) || t("terminal.title")} ${index + 1}`
              }
              selected={tab.id === activeId}
              icon={activePaneIcon(tab)}
              status={<TabAgentStatus state={status} />}
              onSelect={() => onSelect(tab)}
              onRename={onRename ? (name) => onRename(tab, name) : undefined}
              onNew={onNew ? () => onNew(tab) : undefined}
              onClose={close}
            />
            {close && (
              <TabCloseButton
                aria-label={
                  tab.development
                    ? t("fileTree.hideDevelopmentTerminal")
                    : t("terminal.closeTab", { number: index + 1 })
                }
                title={
                  tab.development
                    ? t("fileTree.hideDevelopmentTerminal")
                    : t("terminal.closeTab", { number: index + 1 })
                }
                onClick={close}
              />
            )}
          </div>
        );
      })}
      {children}
    </div>
  );
}
