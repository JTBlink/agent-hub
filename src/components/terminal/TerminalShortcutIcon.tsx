import { Folder, Layers2, Sparkle, Terminal } from "lucide-react";
import { herdrAgents } from "../../lib/terminalAgents";
import type { ToolbarEntry } from "../../lib/terminalToolbar";
import { cn } from "../../utils";
import { AgentIcon } from "../AgentIcon";
import "./terminalShortcutIcon.css";
import { toolbarIcons } from "./terminalToolbarIcons";

export function TerminalShortcutIcon({
  entry,
  markAgent = false,
  markOverride = false,
  markProject = false,
}: {
  entry: ToolbarEntry;
  markAgent?: boolean;
  markOverride?: boolean;
  markProject?: boolean;
}) {
  const agent =
    entry.icon === "agent"
      ? herdrAgents.find((item) => item.id === entry.agent)
      : undefined;
  const Icon =
    toolbarIcons.find((item) => item.id === entry.icon)?.Icon ?? Terminal;
  const marked = markAgent && entry.action === "agent" && !agent;
  const icon = agent ? (
    <AgentIcon
      agentKey={agent.toolKey}
      className="size-4 !border-0 !bg-transparent"
    />
  ) : (
    <Icon
      size={marked || entry.action === "paste" ? 16 : 15}
      aria-hidden="true"
      className="shrink-0"
    />
  );
  if (!marked && !markOverride && !markProject) return icon;
  const Badge = markOverride ? Layers2 : Folder;
  return (
    <span
      className={cn(
        "terminal-shortcut-marked",
        marked && "terminal-agent-icon",
      )}
      aria-hidden="true"
    >
      {icon}
      {marked && (
        <span className="terminal-agent-mark">
          <Sparkle size={10} fill="currentColor" strokeWidth={1.2} />
          <Sparkle size={5} fill="currentColor" strokeWidth={1.5} />
        </span>
      )}
      {(markOverride || markProject) && (
        <span
          className={cn(
            "terminal-project-mark",
            markOverride && "terminal-project-override-mark",
          )}
        >
          <Badge size={9} strokeWidth={2} />
        </span>
      )}
    </span>
  );
}
