import { Terminal } from "lucide-react";
import { AgentIcon } from "../../../src/components/AgentIcon";
import { ICONS, type Shortcut } from "./toolbarData";

export function ShortcutIcon({
  item,
  size = 16,
}: {
  item: Shortcut;
  size?: number;
}) {
  if (item.agent && item.icon === "agent") {
    return (
      <AgentIcon
        agentKey={item.agent}
        className="shortcut-agent-icon h-4 w-4 !rounded-none !border-0 !bg-transparent"
        imageClassName="!h-full !w-full"
      />
    );
  }
  const Icon = ICONS[item.icon] ?? Terminal;
  return <Icon size={size} aria-hidden="true" />;
}
