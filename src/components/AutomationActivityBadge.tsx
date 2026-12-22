import { memo } from "react";
import { useTranslation } from "react-i18next";
import { useAutomationOverview } from "../hooks/useAutomationOverview";

// Project navigation does not change the global scheduler error count.
export const AutomationActivityBadge = memo(function AutomationActivityBadge({
  id,
}: {
  id: string;
}) {
  const { t, i18n } = useTranslation();
  const { data, restored } = useAutomationOverview(
    i18n.resolvedLanguage ?? i18n.language,
  );
  const count = restored
    ? 0
    : (data?.tasks.reduce(
        (total, task) => total + Number(task.status === "error"),
        0,
      ) ?? 0);
  const label = count > 0 ? t("automation.abnormalTasks", { count }) : "";

  return (
    <>
      <span id={id} role="status" className="sr-only">
        {label}
      </span>
      {count > 0 && (
        <span
          aria-hidden="true"
          title={label}
          className="activity-bar-count absolute flex items-center justify-center rounded-full bg-danger text-bg-secondary tabular-nums"
        >
          {count > 99 ? "99+" : count}
        </span>
      )}
    </>
  );
});
