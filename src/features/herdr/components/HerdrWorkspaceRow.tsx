import { GitBranch } from "lucide-react";
import type { PointerEventHandler } from "react";
import { useTranslation } from "react-i18next";
import type { HerdrWorkspace } from "../lib/herdrControlApi";
import { isHerdrAppSpace } from "../lib/herdrWorkspaces";
import { worktreeDirectoryName } from "../../../lib/worktreeApi";
import { cn } from "../../../utils";
import {
  herdrSpacePalette,
  type HerdrSpaceColor,
} from "../lib/herdrSpaceColors";

const avatarColors = [
  "bg-accent-bg text-accent-light",
  "bg-[color-mix(in_srgb,var(--color-success)_15%,transparent)] text-success",
  "bg-[color-mix(in_srgb,var(--color-warning)_15%,transparent)] text-warning",
  "bg-danger-bg text-danger",
];

export function HerdrWorkspaceRow({
  workspace,
  selected,
  disabled,
  onOpen,
  onPointerDown,
  unavailable = false,
  connector,
  color,
}: {
  workspace: HerdrWorkspace;
  selected: boolean;
  disabled: boolean;
  unavailable?: boolean;
  connector?: "branch" | "last";
  color?: HerdrSpaceColor;
  onOpen: () => void;
  onPointerDown?: PointerEventHandler<HTMLButtonElement>;
}) {
  const { t } = useTranslation();
  const displayName =
    workspace.label ||
    (workspace.directory ? worktreeDirectoryName(workspace.directory) : "");
  const branchLabel =
    workspace.branch ??
    (workspace.detached
      ? [workspace.head?.slice(0, 7), "(detached HEAD)"]
          .filter(Boolean)
          .join(" ")
      : "");
  const showBranch =
    branchLabel &&
    !["main", "master", displayName.toLowerCase()].includes(
      branchLabel.toLowerCase(),
    );
  const colorIndex = Array.from(workspace.workspace_id).reduce(
    (sum, char) => (sum + char.charCodeAt(0)) % avatarColors.length,
    0,
  );
  const tint = color && herdrSpacePalette[color];
  return (
    <button
      data-herdr-item
      data-herdr-workspace={workspace.workspace_id}
      disabled={disabled || unavailable}
      aria-label={[displayName, branchLabel].filter(Boolean).join(" ")}
      aria-pressed={selected}
      title={[workspace.directory ?? t("herdr.directoryUnknown"), branchLabel]
        .filter(Boolean)
        .join("\n")}
      onClick={() => {
        if (!selected || isHerdrAppSpace(workspace.workspace_id)) onOpen();
      }}
      onPointerDown={onPointerDown}
      className={cn(
        "flex min-h-8 w-full items-center gap-2 rounded-md px-2 py-1 text-left text-xs transition-colors disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent",
        selected ? "bg-surface-active" : "hover:bg-surface-hover",
        onPointerDown && "cursor-grab active:cursor-grabbing",
      )}
    >
      {connector ? (
        <GitBranch
          aria-hidden="true"
          data-herdr-connector={connector}
          size={13}
          className="mx-1 shrink-0 text-muted"
          style={tint ? { color: tint } : undefined}
        />
      ) : (
        <span
          aria-hidden="true"
          className={cn(
            "flex h-5 w-5 shrink-0 items-center justify-center rounded text-[10px] font-semibold",
            !tint && avatarColors[colorIndex],
          )}
          style={
            tint
              ? {
                  color: tint,
                  backgroundColor: `color-mix(in srgb, ${tint} 18%, transparent)`,
                }
              : undefined
          }
        >
          {Array.from(displayName)[0]?.toUpperCase()}
        </span>
      )}
      <span className="flex min-w-0 flex-1 items-center gap-2">
        <span
          data-herdr-directory
          className="max-w-full shrink-0 truncate font-medium text-primary"
        >
          {displayName}
        </span>
        {showBranch && (
          <span
            data-herdr-branch
            className="flex-1 truncate text-right text-muted"
          >
            {branchLabel}
          </span>
        )}
      </span>
      {(workspace.ahead ?? 0) > 0 && (
        <span
          className="shrink-0 text-success tabular-nums"
          aria-label={t("git.aheadCount", { count: workspace.ahead ?? 0 })}
        >
          ↑{workspace.ahead}
        </span>
      )}
      {(workspace.behind ?? 0) > 0 && (
        <span
          className="shrink-0 text-danger tabular-nums"
          aria-label={t("git.behindCount", { count: workspace.behind ?? 0 })}
        >
          ↓{workspace.behind}
        </span>
      )}
    </button>
  );
}
