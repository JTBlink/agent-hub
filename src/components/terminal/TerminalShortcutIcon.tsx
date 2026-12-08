import { Terminal } from "lucide-react";
import { herdrAgents } from "../../lib/terminalAgents";
import { toolbarIcons, type ToolbarEntry } from "../../lib/terminalToolbar";
import { AgentIcon } from "../AgentIcon";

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
  const icon = agent ? (
    <AgentIcon
      agentKey={agent.toolKey}
      className="size-4 !border-0 !bg-transparent"
    />
  ) : (
    <Icon size={15} aria-hidden="true" className="shrink-0" />
  );
  if (!markAgent || entry.action !== "agent" || agent) return icon;
  return (
    <span
      className="relative inline-flex size-5 shrink-0 items-end"
      aria-hidden="true"
    >
      {icon}
      <span className="absolute right-0 top-0 rounded-sm bg-bg-secondary/90 px-0.5 text-[8px] font-semibold leading-[10px] text-accent ring-1 ring-bg-secondary">
        AI
      </span>
    </span>
  );
}
