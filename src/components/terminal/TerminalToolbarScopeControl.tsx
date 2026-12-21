import { useLayoutEffect, useRef } from "react";
import { FolderGit2, Globe2 } from "lucide-react";
import { useTranslation } from "react-i18next";
import { PROJECT_SHORTCUTS_FILE } from "../../lib/terminalToolbar";
import { SingleChoiceGroup } from "../SingleChoiceGroup";

export type ToolbarScope = "global" | "project";

export interface ToolbarScopeControl {
  worktreePath: string;
  worktreeName: string;
  projectReady: boolean;
  loading: boolean;
  error?: string;
  onRetry: () => void;
  onChange: (scope: ToolbarScope) => void;
}

export function TerminalToolbarScopeControl({
  value,
  control,
  disabled,
  focus,
  onChange,
}: {
  value: ToolbarScope;
  control: ToolbarScopeControl;
  disabled: boolean;
  focus?: boolean;
  onChange: (scope: ToolbarScope) => void;
}) {
  const { t } = useTranslation();
  const picker = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (focus)
      picker.current
        ?.querySelector<HTMLButtonElement>('button[aria-checked="true"]')
        ?.focus();
  }, [focus]);

  return (
    <div className="flex shrink-0 flex-wrap items-center justify-between gap-x-4 gap-y-2 border-b border-border-subtle bg-bg-secondary px-3 py-2 sm:px-5">
      <div
        ref={picker}
        className="rounded-lg border border-border-subtle bg-surface p-0.5"
      >
        <SingleChoiceGroup<ToolbarScope>
          label={t("terminalToolbar.scope")}
          value={value}
          onChange={onChange}
          options={[
            {
              value: "global",
              label: t("terminalToolbar.global"),
              icon: <Globe2 size={14} aria-hidden="true" />,
              disabled,
            },
            {
              value: "project",
              label: t("terminalToolbar.projectScope"),
              icon: <FolderGit2 size={14} aria-hidden="true" />,
              disabled: disabled || !control.projectReady,
            },
          ]}
        />
      </div>
      {value === "project" ? (
        <span
          className="min-w-0 truncate text-xs text-secondary"
          title={control.worktreePath + "/" + PROJECT_SHORTCUTS_FILE}
        >
          {control.worktreeName} · {PROJECT_SHORTCUTS_FILE}
        </span>
      ) : control.error && !control.projectReady ? (
        <div className="flex min-w-0 items-center gap-2">
          <span
            role="alert"
            title={control.error}
            className="min-w-0 truncate text-xs text-danger"
          >
            {t("terminalToolbar.projectLoadFailed")}
          </span>
          <button
            type="button"
            className="app-button-ghost shrink-0 text-xs"
            disabled={disabled}
            onClick={control.onRetry}
          >
            {t("common.retry")}
          </button>
        </div>
      ) : control.loading ? (
        <span role="status" className="text-xs text-secondary">
          {t("common.loading")}
        </span>
      ) : null}
    </div>
  );
}
