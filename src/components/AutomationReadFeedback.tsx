import { useId } from "react";
import { ShieldAlert } from "lucide-react";
import { useTranslation } from "react-i18next";
import type { AutomationOverview } from "../lib/tauri";
import { ToggleSwitch } from "./ToggleSwitch";

function AutomationPermissionHint({
  paths,
  expanded,
  onToggle,
}: {
  paths: string[];
  expanded: boolean;
  onToggle: () => void;
}) {
  const { t } = useTranslation();
  const heading = useId();
  const label = t("automation.permissions.showHint");

  return (
    <section
      aria-labelledby={heading}
      className="space-y-2 rounded-lg border border-border bg-surface p-3 text-sm text-secondary"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id={heading} className="flex items-center gap-2 font-medium">
          <ShieldAlert aria-hidden="true" className="h-4 w-4 text-muted" />
          {t("automation.permissions.title")}
        </h2>
        <div className="flex items-center gap-2 text-xs text-muted">
          <span>{label}</span>
          <ToggleSwitch title={label} checked={expanded} onChange={onToggle} />
        </div>
      </div>
      {expanded && (
        <>
          <p className="text-xs text-muted">
            {t("automation.permissions.guide")}
          </p>
          <ul className="list-inside list-disc break-words text-xs text-muted">
            {paths.map((path) => (
              <li key={path}>{path}</li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}

export function AutomationReadFeedback({
  error,
  issues,
  showPermissionHints,
  togglePermissionHints,
}: {
  error: string | null;
  issues: AutomationOverview["issues"];
  showPermissionHints: boolean;
  togglePermissionHints: () => void;
}) {
  const { t } = useTranslation();
  const failures = issues.filter((issue) => !issue.permission_path);
  const permissionPaths = issues.flatMap((issue) =>
    issue.permission_path ? [issue.permission_path] : [],
  );
  return (
    <>
      {error !== null && (
        <div
          role="alert"
          className="rounded-lg border border-danger/30 bg-danger-bg p-3 text-sm text-danger"
        >
          <p>{t("automation.loadFailed")}</p>
          <p className="mt-1 break-words">{error}</p>
        </div>
      )}
      {!!failures.length && (
        <div
          role="alert"
          className="rounded-lg border border-border bg-surface p-3 text-sm text-secondary"
        >
          <p className="font-medium">{t("automation.partialFailure")}</p>
          <ul className="mt-1 list-inside list-disc space-y-1 break-words text-xs text-muted">
            {failures.map((issue, index) => (
              <li key={`${issue.source}-${index}`}>
                {t(`automation.sources.${issue.source}`)}: {issue.message}
              </li>
            ))}
          </ul>
        </div>
      )}
      {!!permissionPaths.length && (
        <AutomationPermissionHint
          paths={[...new Set(permissionPaths)]}
          expanded={showPermissionHints}
          onToggle={togglePermissionHints}
        />
      )}
    </>
  );
}
