import { ChartColumn } from "lucide-react";
import { ApplicationManagementIcon } from "../../../src/components/ApplicationManagementIcon";
import { SkillIcon } from "../../../src/components/SkillIcon";
import { ThemedSelect } from "../../../src/components/ThemedSelect";
import { isEnabled, type Flag, type Overrides } from "./flags";

function EntryIcon({ name }: { name: string }) {
  if (name === "applications")
    return <ApplicationManagementIcon className="size-4" />;
  if (name === "skill") return <SkillIcon className="size-4" />;
  if (name === "chart-column") return <ChartColumn className="size-4" />;
  return <span className={`codicon codicon-${name}`} />;
}

export function EntryLabel({ entry }: { entry: Flag }) {
  return (
    <>
      <span className="entry-icon" aria-hidden="true">
        <EntryIcon name={entry.icon} />
      </span>
      <span className="preview-entry-label">{entry.name}</span>
    </>
  );
}

export function FlagRow({
  flag,
  overrides,
  onSelect,
}: {
  flag: Flag;
  overrides: Overrides;
  onSelect: (choice: string) => void;
}) {
  const value = overrides[flag.id] ?? "default";
  const onLabel = "显示";
  const offLabel = "隐藏";
  return (
    <li className="flag-row" data-changed={value !== "default"}>
      <div className="min-w-0">
        <div className="flex items-center gap-2">
          <h3 id={`flag-${flag.id}`} className="text-sm font-semibold">
            {flag.name}
          </h3>
          {value !== "default" && <span className="override-tag">已修改</span>}
        </div>
        {flag.description && (
          <p className="mt-1 text-xs leading-5 text-secondary">
            {flag.description}
          </p>
        )}
        <code className="mt-1 block break-all text-xs leading-4 text-muted">
          #sidebar-{flag.id}
        </code>
      </div>
      <div className="flag-control">
        <ThemedSelect
          className="w-full"
          value={value}
          aria-label={`${flag.name}侧边栏入口`}
          onChange={(event) => onSelect(event.target.value)}
        >
          <option value="default">
            默认（{flag.defaultOn ? onLabel : offLabel}）
          </option>
          <option value="on">{onLabel}</option>
          <option value="off">{offLabel}</option>
        </ThemedSelect>
        <span className="mt-1 block text-xs text-muted">
          当前{isEnabled(flag, overrides) ? onLabel : offLabel}
        </span>
      </div>
    </li>
  );
}
