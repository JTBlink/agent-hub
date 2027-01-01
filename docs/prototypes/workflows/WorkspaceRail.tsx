import {
  Bot,
  MessagesSquare,
  Clock3,
  GitBranch,
  Layers,
  Workflow,
  ListChecks,
  FolderOpen,
} from "lucide-react";
export type Page = "automation" | "workflows" | "agents" | "groups";
export function WorkspaceRail({
  active,
  go,
}: {
  active: Page;
  go: (p: Page) => void;
}) {
  return (
    <aside className="rail workbench-activity-bar">
      <FolderOpen />
      <GitBranch />
      <ListChecks />
      {(
        [
          ["agents", "Agent", Bot],
          ["groups", "消息", MessagesSquare],
          ["automation", "自动化任务", Clock3],
          ["workflows", "工作流", Workflow],
        ] as const
      ).map(([id, label, Icon]) => (
        <button
          key={id}
          title={label}
          aria-label={label}
          aria-pressed={active === id}
          onClick={() => go(id)}
        >
          <Icon />
        </button>
      ))}
      <Layers />
    </aside>
  );
}
