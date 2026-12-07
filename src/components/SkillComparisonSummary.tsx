import { Folder, GitCompare, Globe, HardDrive } from "lucide-react";
import { useTranslation } from "react-i18next";
import type { ManagedSkill, SkillSourceDiff } from "../lib/tauri";
import { compactHomePath } from "../utils";

export function SkillComparisonSummary({
  skill,
  local,
  diff,
}: {
  skill: Pick<ManagedSkill, "central_path" | "source_ref" | "version">;
  local: boolean;
  diff: { data?: SkillSourceDiff; error?: string; loading: boolean };
}) {
  const { t } = useTranslation();
  const comparison = diff.data;
  const sides = [
    {
      key: "central",
      icon: HardDrive,
      label: t("mySkills.contentComparison.centralVersion"),
      path: comparison?.central_path ?? skill.central_path,
      version: comparison ? comparison.central_version : skill.version,
    },
    {
      key: "source",
      icon: local ? Folder : Globe,
      label: t(
        local
          ? "mySkills.contentComparison.localVersion"
          : "mySkills.contentComparison.sourceVersion",
      ),
      path: comparison?.source_path ?? skill.source_ref,
      version: comparison?.source_version,
    },
  ];
  let status;
  if (diff.loading) {
    status = t("mySkills.contentComparison.comparing");
  } else if (diff.error) {
    status = t("mySkills.sourceDiffUnavailable");
  } else if (!comparison) {
    status = t("mySkills.contentComparison.notCompared");
  } else if (comparison.entries.length === 0) {
    status = t("mySkills.sourceDiff.noChanges");
  } else {
    const { entries } = comparison;
    status = t("mySkills.contentComparison.summary", {
      count: entries.length,
      added: entries.filter(({ status }) => status === "added").length,
      modified: entries.filter(({ status }) => status === "modified").length,
      removed: entries.filter(({ status }) => status === "removed").length,
    });
  }

  return (
    <section aria-label={t("mySkills.contentComparison.overview")}>
      <div className="grid gap-px border-y border-border-subtle bg-border-subtle sm:grid-cols-2">
        {sides.map(({ key, icon: Icon, label, path, version }) => {
          const displayPath = path && compactHomePath(path);
          return (
            <div
              key={key}
              className="flex min-w-0 gap-2.5 bg-surface px-3 py-2.5"
            >
              <Icon
                aria-hidden="true"
                className="mt-0.5 h-4 w-4 shrink-0 text-muted"
              />
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs">
                  <span className="font-semibold text-primary">{label}</span>
                  {version && (
                    <span className="font-mono text-muted">
                      {`v${version.replace(/^v/, "")}`}
                    </span>
                  )}
                  {comparison?.version_comparison === `${key}_newer` && (
                    <span className="rounded bg-accent-bg px-1.5 py-0.5 text-accent-light">
                      {t("mySkills.contentComparison.newerVersion")}
                    </span>
                  )}
                </div>
                {displayPath && (
                  <p
                    className="mt-1 truncate font-mono text-xs text-muted"
                    title={displayPath}
                  >
                    {displayPath}
                  </p>
                )}
              </div>
            </div>
          );
        })}
      </div>
      <p
        role="status"
        className="flex items-start gap-2 bg-bg-secondary px-3 py-2 text-xs text-secondary"
      >
        <GitCompare
          aria-hidden="true"
          className="h-3.5 w-3.5 shrink-0 text-muted"
        />
        {status}
      </p>
    </section>
  );
}
