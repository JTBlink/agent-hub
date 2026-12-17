import { useState } from "react";
import { Loader2 } from "lucide-react";
import { useTranslation } from "react-i18next";
import { useSkillVersionFiles } from "../hooks/useSkillVersionFiles";
import { formatGitCommitTime } from "../lib/gitTime";
import type { ManagedSkill, SkillGroup } from "../lib/tauri";
import {
  versionAgentNames,
  type SkillContentVersion,
} from "../lib/projectSkillUpload";
import { cn } from "../utils";
import { DocumentDiffViewer } from "./DocumentDiffViewer";
import { ProjectSkillUploadTarget } from "./ProjectSkillUploadTarget";

/**
 * Pick which content to upload when a skill's project copies differ. Agents
 * holding the same content are one choice, so the list shows real
 * alternatives only.
 */
export function ProjectSkillConflictPreview({
  projectId,
  versions,
  selectedKey,
  managedSkills,
  skillGroups,
  selectedGroup,
  onSelectGroup,
  onSelectVersion,
}: {
  projectId: string;
  versions: SkillContentVersion[];
  selectedKey: string;
  managedSkills: ManagedSkill[];
  skillGroups: SkillGroup[];
  selectedGroup?: string;
  onSelectGroup: (groupId: string) => void;
  onSelectVersion: (key: string) => void;
}) {
  const { t, i18n } = useTranslation();
  const [compareKey, setCompareKey] = useState<string | null>(null);
  const [activeFile, setActiveFile] = useState<string | null>(null);
  const versionFiles = useSkillVersionFiles(projectId, versions);
  const filesByVersion =
    versionFiles.status === "ready" ? versionFiles.files : null;

  const selected = versions.find((version) => version.key === selectedKey);
  const others = versions.filter((version) => version.key !== selectedKey);
  const compare =
    others.find((version) => version.key === compareKey) ?? others[0];
  const selectedFiles = (selected && filesByVersion?.[selected.key]) || {};
  const compareFiles = (compare && filesByVersion?.[compare.key]) || {};
  const changedFiles = Array.from(
    new Set([...Object.keys(selectedFiles), ...Object.keys(compareFiles)]),
  )
    .sort()
    .filter((name) => selectedFiles[name] !== compareFiles[name]);
  const file =
    activeFile && changedFiles.includes(activeFile)
      ? activeFile
      : (changedFiles[0] ?? null);

  return (
    <div className="space-y-4">
      <div
        role="radiogroup"
        aria-label={t("project.updateCenterChooseTitle")}
        className="space-y-2"
      >
        {versions.map((version, index) => {
          const checked = version.key === selectedKey;
          const modified =
            version.lastModifiedAt === null
              ? null
              : formatGitCommitTime(
                  version.lastModifiedAt / 1000,
                  i18n.language,
                );
          return (
            <label
              key={version.key}
              className={cn(
                "flex cursor-pointer items-start gap-3 rounded-lg border px-3 py-2.5 transition-colors",
                checked
                  ? "border-accent-border bg-accent/10"
                  : "border-border-subtle hover:bg-surface-hover",
              )}
            >
              <input
                type="radio"
                name="center-upload-version"
                className="mt-0.5"
                checked={checked}
                onChange={() => onSelectVersion(version.key)}
              />
              <span className="min-w-0 flex-1">
                <span className="block break-words text-sm font-medium text-primary">
                  {versionAgentNames(version)}
                </span>
                {modified && (
                  <span className="mt-0.5 block text-xs text-muted">
                    {t("project.updateCenterVersionModified", {
                      time: modified,
                    })}
                  </span>
                )}
              </span>
              {index === 0 && version.lastModifiedAt !== null && (
                <span className="shrink-0 rounded-full bg-accent/15 px-2 py-0.5 text-xs text-accent-light">
                  {t("project.updateCenterVersionLatest")}
                </span>
              )}
            </label>
          );
        })}
      </div>

      <section className="space-y-2">
        {others.length > 1 && (
          <div className="flex flex-wrap items-center gap-1.5 text-xs text-muted">
            <span>{t("project.updateCenterCompareWith")}</span>
            {others.map((version) => (
              <button
                key={version.key}
                type="button"
                aria-pressed={version === compare}
                onClick={() => setCompareKey(version.key)}
                className={cn(
                  "max-w-full truncate rounded-full px-2 py-0.5",
                  version === compare
                    ? "bg-accent text-[var(--color-on-accent)]"
                    : "bg-surface-hover text-secondary",
                )}
              >
                {versionAgentNames(version)}
              </button>
            ))}
          </div>
        )}
        {versionFiles.status === "error" ? (
          <div
            role="alert"
            className="rounded-lg border border-border-subtle px-3 py-4 text-center text-xs text-muted"
          >
            {t("project.updateCenterPreviewFailed")}
          </div>
        ) : filesByVersion === null ? (
          <div className="flex items-center justify-center gap-2 py-6 text-xs text-muted">
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
            {t("common.loading")}
          </div>
        ) : file && compare ? (
          <>
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted">
              <div className="flex max-h-16 flex-wrap gap-1 overflow-y-auto">
                {changedFiles.map((name) => (
                  <button
                    key={name}
                    type="button"
                    aria-pressed={file === name}
                    onClick={() => setActiveFile(name)}
                    className={cn(
                      "rounded px-2 py-0.5 font-mono",
                      file === name
                        ? "bg-accent text-[var(--color-on-accent)]"
                        : "bg-surface-hover text-secondary",
                    )}
                  >
                    {name}
                  </button>
                ))}
              </div>
              <span>{t("project.updateCenterDiffLegend")}</span>
            </div>
            <DocumentDiffViewer
              original={compareFiles[file] ?? ""}
              updated={selectedFiles[file] ?? ""}
              className="max-h-64 overflow-y-auto"
            />
          </>
        ) : (
          <div className="rounded-lg border border-border-subtle px-3 py-4 text-center text-xs text-muted">
            {t("project.updateCenterNoDiff")}
          </div>
        )}
      </section>

      {selected && (
        <ProjectSkillUploadTarget
          variant={selected.variants[0]}
          managedSkills={managedSkills}
          skillGroups={skillGroups}
          selectedGroup={selectedGroup}
          onSelectGroup={onSelectGroup}
        />
      )}
    </div>
  );
}
