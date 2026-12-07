import { useTranslation } from "react-i18next";
import type { ManagedSkill } from "../lib/tauri";
import { isLocalSkillSource } from "../lib/skillUpdatePresentation";
import { compactHomePath } from "../utils";

/** Import origin is provenance, independent from the usable library copy. */
export function SkillImportProvenance({
  skill,
  sourceMissing = skill.update_status === "source_missing",
  busy,
  onRelink,
  onDetach,
}: {
  skill: Pick<ManagedSkill, "source_type" | "source_ref" | "update_status">;
  sourceMissing?: boolean;
  busy?: boolean;
  onRelink?: () => void;
  onDetach?: () => void;
}) {
  const { t } = useTranslation();
  if (!isLocalSkillSource(skill) || !skill.source_ref) return null;
  return (
    <div className="mb-4 rounded-lg border border-border-subtle px-3 py-2 text-xs text-muted">
      <div className="flex flex-wrap items-center gap-2">
        <p className="font-medium text-secondary">
          {t("mySkills.importProvenance.title")}
        </p>
        {sourceMissing && (
          <span className="rounded bg-surface-hover px-1.5 py-0.5 text-muted">
            {t("mySkills.importProvenance.unavailable")}
          </span>
        )}
      </div>
      <p className="mt-1 break-all font-mono">
        {compactHomePath(skill.source_ref)}
      </p>
      <p className="mt-1">{t("mySkills.importProvenance.hint")}</p>
      {sourceMissing && (onRelink || onDetach) && (
        <div className="mt-2 flex gap-2">
          {onRelink && (
            <button
              disabled={busy}
              onClick={onRelink}
              className="rounded border border-border-subtle px-2 py-1 hover:bg-surface-hover disabled:opacity-50"
            >
              {t("mySkills.updateActions.relink")}
            </button>
          )}
          {onDetach && (
            <button
              disabled={busy}
              onClick={onDetach}
              className="rounded border border-border-subtle px-2 py-1 hover:bg-surface-hover disabled:opacity-50"
            >
              {t("mySkills.updateActions.detachSource")}
            </button>
          )}
        </div>
      )}
    </div>
  );
}
