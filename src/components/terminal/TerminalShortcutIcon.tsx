import { Terminal } from "lucide-react";
import { herdrAgents } from "../../lib/terminalAgents";
import { toolbarIcons, type ToolbarEntry } from "../../lib/terminalToolbar";
import { AgentIcon } from "../AgentIcon";

export function TerminalShortcutIcon({ entry }: { entry: ToolbarEntry }) {
  const agent = herdrAgents.find((item) => item.id === entry.agent);
  if (entry.icon === "agent" && agent) {
    return (
      <AgentIcon
        agentKey={agent.toolKey}
        className="size-4 !border-0 !bg-transparent"
      />
    );
  }
  const Icon =
    toolbarIcons.find((item) => item.id === entry.icon)?.Icon ?? Terminal;
  return <Icon size={15} aria-hidden="true" className="shrink-0" />;
}
