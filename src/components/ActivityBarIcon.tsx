import { ChartColumn } from "lucide-react";
import type { ComponentType } from "react";
import "@vscode/codicons/dist/codicon.css";
import { ApplicationManagementIcon } from "./ApplicationManagementIcon";
import { SkillIcon } from "./SkillIcon";

export type ActivityIcon = string | ComponentType<{ className?: string }>;

export function ActivityBarIcon({
  name,
  className = "activity-bar-icon",
}: {
  name: ActivityIcon;
  className?: string;
}) {
  if (typeof name !== "string") {
    const Icon = name;
    return <Icon className={className} />;
  }
  if (name === "applications")
    return <ApplicationManagementIcon className={className} />;
  if (name === "chart-column")
    return <ChartColumn className={className} aria-hidden="true" />;
  if (name === "skill") return <SkillIcon className={className} />;
  return (
    <span
      className={`codicon codicon-${name} ${className}`}
      aria-hidden="true"
    />
  );
}
