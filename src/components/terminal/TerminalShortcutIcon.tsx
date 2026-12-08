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
  const agent = herdrAgents.find((item) => item.id === entry.agent);
  const Icon =
    toolbarIcons.find((item) => item.id === entry.icon)?.Icon ?? Terminal;
  const icon =
    entry.icon === "agent" && agent ? (
      <AgentIcon
        agentKey={agent.toolKey}
        className="size-4 !border-0 !bg-transparent"
      />
    ) : (
      <Icon size={15} aria-hidden="true" className="shrink-0" />
    );
  if (!markAgent || entry.action !== "agent") return icon;
  return (
    <span className="inline-flex shrink-0 items-center gap-1" aria-hidden="true">
      {icon}
      <span className="rounded-sm border border-accent-border bg-accent-bg px-0.5 text-[9px] font-semibold leading-[11px] text-accent">
        AI
      </span>
    </span>
  );
}
