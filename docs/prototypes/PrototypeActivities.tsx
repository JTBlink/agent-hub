import type { ReactNode } from "react";
import { TerminalSquare } from "lucide-react";
import { ActivityOverflow } from "../../src/components/ActivityOverflow";
import standard from "../../products/standard.json";
import { modules } from "../../products/workbench.json";
import { ActivityBarIcon } from "../../src/components/ActivityBarIcon";
import zh from "../../src/i18n/zh.json";

export function ModuleItem({ id }: { id: string }) {
  const module = modules[id as keyof typeof modules];
  if (!module) return null;
  const icon = "icon" in module ? module.icon : TerminalSquare;
  const key = "label" in module ? module.label : "herdr.title";
  const [section, item] = key.split(".");
  const labels = zh[section as keyof typeof zh] as
    Record<string, string> | undefined;
  const title = labels?.[item] ?? key;
  return (
    <span
      key={id}
      className="activity-bar-item relative flex w-full items-center justify-center text-muted"
      title={title}
      aria-hidden="true"
    >
      <ActivityBarIcon name={icon} />
      <span className="activity-label">{title}</span>
    </span>
  );
}

export function PrototypeActivities({
  active,
  render,
}: {
  active: string;
  render: (id: string) => ReactNode;
}) {
  return (
    <ActivityOverflow
      label="更多视图"
      triggerClass="activity-bar-item relative flex w-full items-center justify-center text-muted hover:text-primary"
      items={standard.sidebar.primary
        .filter((id) => id !== "agent-team")
        .map((id) => ({
          id,
          active: id === active,
          node: render(id) ?? <ModuleItem id={id} />,
        }))}
    />
  );
}
