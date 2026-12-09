import { Sparkle, Terminal } from "lucide-react";
import { herdrAgents } from "../../lib/terminalAgents";
import type { ToolbarEntry } from "../../lib/terminalToolbar";
import { AgentIcon } from "../AgentIcon";
import "./terminalShortcutIcon.css";
import { toolbarIcons } from "./terminalToolbarIcons";

export function TerminalShortcutIcon({
  entry,
  markAgent = false,
}: {
  entry: ToolbarEntry;
  markAgent?: boolean;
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
  if (!marked) return icon;
  return (
    <span className="terminal-agent-icon" aria-hidden="true">
      {icon}
      <span className="terminal-agent-mark">
        <Sparkle size={10} fill="currentColor" strokeWidth={1.2} />
        <Sparkle size={5} fill="currentColor" strokeWidth={1.5} />
      </span>
    </span>
  );
}
