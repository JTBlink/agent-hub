import { useTranslation } from "react-i18next";
import type { IssueLaunchMode } from "../../lib/taskPrompt";
import { ThemedSelect } from "../ThemedSelect";

export function TaskIssueModeSelect({
  value,
  disabled,
  onChange,
}: {
  value: IssueLaunchMode;
  disabled: boolean;
  onChange: (mode: IssueLaunchMode) => void;
}) {
  const { t } = useTranslation();
  const label = t("tasks.launch.issueMode");
  return (
    <label className="block space-y-1">
      <span>{label}</span>
      <ThemedSelect
        aria-label={label}
        value={value}
        disabled={disabled}
        className="w-full"
        onChange={(event) =>
          onChange(event.target.value === "refine" ? "refine" : "complete")
        }
      >
        <option value="complete">{t("tasks.launch.completeIssue")}</option>
        <option value="refine">{t("tasks.launch.refineIssue")}</option>
      </ThemedSelect>
      <span className="block text-xs text-muted">
        {t(
          value === "refine"
            ? "tasks.launch.refineIssueHint"
            : "tasks.launch.completeIssueHint",
        )}
      </span>
    </label>
  );
}
